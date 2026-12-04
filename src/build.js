import * as THREE from 'three';
import { WALL_H, WALLS, FLOORS, BAYS, SHAFTS, CEILING_LIGHTS, PX_PER_M, BAY_TW, mx, mz } from './plan.js';
import { createFloorMaterial, createWallMaterial, WALL_TEX_METERS, skyTexture } from './textures.js';
import { invalidateShadows } from './core/scene.js';

const ROOM_PROBE = 0.45; // 墙面取样点距墙中心线的距离（米）

export function buildApartment(scene, envTexture) {
  const root = new THREE.Group();
  root.name = 'apartment';
  scene.add(root);

  const colliders = [];
  const floorMeshes = [];
  const wallMeshes = [];
  const nicheMeshes = [];
  const sliders = [];
  const interactions = [];

  // 东墙排气道风口：设置里可开关，默认关闭，关闭时用同款墙板补实洞口
  const ventGroup = new THREE.Group();
  ventGroup.name = 'vent-louver';
  ventGroup.visible = false;
  root.add(ventGroup);
  let ventInfill = null;

  // 房间矩形（米），用于判断墙体两侧归属
  const roomRects = FLOORS.map((f) => ({
    room: f.room,
    x1: mx(f.x1), x2: mx(f.x2), z1: mz(f.z1), z2: mz(f.z2),
  }));

  function roomAt(x, z) {
    for (const r of roomRects) {
      if (x >= r.x1 - 0.01 && x <= r.x2 + 0.01 && z >= r.z1 - 0.01 && z <= r.z2 + 0.01) return r.room;
    }
    return null;
  }

  // BoxGeometry 每个面 UV 都是 0..1，按面的实际尺寸换算成重复次数
  function scaleWallUVs(geo, sx, sy, sz) {
    const uv = geo.attributes.uv;
    const faceDims = [
      [sz, sy], [sz, sy], // +x, -x
      [sx, sz], [sx, sz], // +y, -y
      [sx, sy], [sx, sy], // +z, -z
    ];
    for (let f = 0; f < 6; f++) {
      const su = faceDims[f][0] / WALL_TEX_METERS;
      const sv = faceDims[f][1] / WALL_TEX_METERS;
      for (let i = f * 4; i < f * 4 + 4; i++) {
        uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
      }
    }
    uv.needsUpdate = true;
  }

  // T 形交接：把抵接墙端头埋进支承墙中心线，端头面不再与支承墙侧面共面（消除闪烁），
  // 交点也落在中心线上，长墙才能按房间正确切段。
  // L 形拐角（两墙互相抵接结束）：端头埋到中心线会留下全高竖缝，
  // 改为贴支承墙外表面内退 1px，拐角闭合且不共面
  const wallsGeo = WALLS.map((w) => {
    const snap = (end, isFrom) => {
      let support = null;
      let closest = Infinity;
      for (const p of WALLS) {
        if (p.o === w.o) continue;
        // Include wall thickness in both axes: endpoints that meet at the
        // visible faces can still be a few pixels apart at their centerlines.
        if (w.at < p.from - w.t / 2 - 1 || w.at > p.to + w.t / 2 + 1) continue;
        const distance = Math.abs(end - p.at);
        if (distance > (p.t + w.t) / 2 + 1 || distance >= closest) continue;
        support = p;
        closest = distance;
      }
      if (!support) return end;
      // Embed the end just inside the far face of the supporting wall. This
      // seals the joint while keeping the terminating wall's end cap hidden.
      const overlap = Math.min(0.25, support.t / 4);
      return support.at + (isFrom ? -1 : 1) * (support.t / 2 - overlap);
    };
    return { ...w, from: snap(w.from, true), to: snap(w.to, false) };
  });

  // 其他方向的墙体在本墙上的交点，用于把长墙切成单房间段
  const hBreaks = wallsGeo.filter((w) => w.o === 'h').map((w) => ({ at: mz(w.at), from: mx(w.from), to: mx(w.to) }));
  const vBreaks = wallsGeo.filter((w) => w.o === 'v').map((w) => ({ at: mx(w.at), from: mz(w.from), to: mz(w.to) }));

  function splitByJunctions(o, c, s, e) {
    const breaks = (o === 'v' ? hBreaks : vBreaks)
      .filter((b) => b.from - 0.02 <= c && c <= b.to + 0.02 && b.at > s + 0.005 && b.at < e - 0.005)
      .map((b) => b.at)
      .sort((p, q) => p - q);
    const spans = [];
    let cursor = s;
    for (const at of breaks) {
      spans.push([cursor, at]);
      cursor = at;
    }
    spans.push([cursor, e]);
    return spans;
  }

  // ---------- 材质 ----------

  // 墙面材质自带的墙脚/墙顶光衰与吊顶交界处理见 createWallMaterial()
  const wallMat = createWallMaterial();
  // 屋顶的顶面与外侧立面与墙体同材质；关掉墙顶剔除直射光，
  // 否则屋顶顶面在阳光下会被压暗
  const roofMat = createWallMaterial({}, { ceilingCut: false });
  // 暖白哑光顶面，靠轻微自发光补足室内漫反射
  const ceilMat = new THREE.MeshStandardMaterial({
    color: 0xefe9df, roughness: 0.97, emissive: 0xeee6d9, emissiveIntensity: 0.2,
  });
  // 哑光枪灰窗框
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x353836, roughness: 0.5, metalness: 0.7 });
  // 奶油色肤感门套与门板
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: 0.7 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xefe9df, roughness: 0.64 });
  const entryDoorMat = new THREE.MeshStandardMaterial({ color: 0x4a382c, roughness: 0.55 });
  // 门扇无论从房间哪一侧受光都必须完整投影。
  doorMat.shadowSide = THREE.DoubleSide;
  entryDoorMat.shadowSide = THREE.DoubleSide;
  const doorPanelMat = new THREE.MeshStandardMaterial({ color: 0xe3dcd0, roughness: 0.68 });
  const doorShadowBlockerMat = new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe8e8, transparent: true, opacity: 0.08, roughness: 0.03, metalness: 0,
    ior: 1.52, side: THREE.DoubleSide, depthWrite: false,
  });
  // 顶灯点光源不投影，墙体挡不住别屋的灯，玻璃近镜面会把它们映成一串高光点；
  // 玻璃只保留 HDRI 环境反射，剔掉直射高光
  glassMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      '#include <lights_fragment_end>\n\treflectedLight.directSpecular = vec3( 0.0 );'
    );
  };
  // 拉丝枪灰五金
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x777b7b, roughness: 0.4, metalness: 0.88 });
  const lampMat = new THREE.MeshStandardMaterial({
    // 白天是乳白灯罩，只有夜里才靠自发光点亮；
    // 底色若偏黑，关灯后会在吊顶上留下一个个黑圆洞
    color: 0xf3eee5, emissive: 0xffdfae, emissiveIntensity: 2.2, roughness: 0.72,
  });
  // 点击关灯后的灯罩：保留乳白底色，去掉自发光
  const lampOffMat = new THREE.MeshStandardMaterial({
    color: 0xd8d0c2, roughness: 0.82,
  });

  // 玻璃/五金保留完整 HDRI 反射，不随室内环境光一起压暗
  const glossyMaterials = [glassMat, frameMat, metalMat];
  glassMat.envMapIntensity = 1.2;
  if (envTexture) {
    for (const mat of glossyMaterials) mat.envMap = envTexture;
  }

  // ---------- 工具 ----------

  function box(sx, sy, sz, mat, x, y, z, { cast = true, receive = true, parent = root } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    if (mat === wallMat) mesh.userData.surface = 'wall';
    parent.add(mesh);
    return mesh;
  }

  function addCollider(x1, x2, z1, z2) {
    const collider = {
      minX: Math.min(x1, x2), maxX: Math.max(x1, x2),
      minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2),
    };
    colliders.push(collider);
    return collider;
  }

  function setColliderRect(collider, x1, x2, z1, z2) {
    collider.minX = Math.min(x1, x2);
    collider.maxX = Math.max(x1, x2);
    collider.minZ = Math.min(z1, z2);
    collider.maxZ = Math.max(z1, z2);
  }

  function updateInteractions(dt) {
    for (const it of interactions) it.update(dt);
  }

  // ---------- 地面 ----------

  // ---------- 吊顶覆盖范围 ----------
  // 吊顶要铺满室内并盖住全部墙顶：墙体投影按中心线/外表面参与并集，
  // 相邻房间在墙顶对接，墙顶与吊顶之间不再有朝天缝。
  const wallBands = wallsGeo.map((w) => {
    const half = w.t / PX_PER_M / 2;
    return w.o === 'v'
      ? { o: 'v', c: mx(w.at), half, s: mz(w.from), e: mz(w.to) }
      : { o: 'h', c: mz(w.at), half, s: mx(w.from), e: mx(w.to) };
  });

  // 阳台东墙与客厅东外墙（v@2034）同线同厚，向南直接延续
  const eastWallT = 37 / PX_PER_M;
  const eastWallX = mx(2034);

  const coverRects = [];

  // 屋顶覆盖 = 房间矩形 ∪ 全部墙体投影 ∪ 阳台东侧实墙 ∪ 飘窗凸出体量。
  // 逐条边外扩只在整条边同属室内或室外时成立：外墙拐角处垂直于该边的墙顶、
  // 以及阳台这类不在 WALLS 里的围护，都会漏出半墙厚的平台。这里先把房间
  // 与墙体投影全部并入覆盖集合，再按坐标网格求并集，屋顶外边界即建筑轮廓，
  // 所有墙顶与拐角都是齐平 90° 收口。
  function buildCoverGrid(rects) {
    // 相邻边界的坐标常常只差 1px 级（如厨房东墙外表面 7.861 与门厅地面 7.867），
    // 不合并就会在屋顶上留下几毫米宽的朝天细缝，远看像一道分割线。
    // 先把 1cm 以内的坐标并成一条，再按格子中心判断归属，细缝即消失。
    const merge = (list) => {
      const sorted = [...new Set(list)].sort((a, b) => a - b);
      const out = [sorted[0]];
      for (let k = 1; k < sorted.length; k++) {
        if (sorted[k] - out[out.length - 1] > 0.01) out.push(sorted[k]);
      }
      return out;
    };
    const xs = merge(rects.flatMap((r) => [r.x1, r.x2]));
    const zs = merge(rects.flatMap((r) => [r.z1, r.z2]));
    const nx = xs.length - 1;
    const nz = zs.length - 1;
    const filled = Array.from({ length: nz }, () => new Uint8Array(nx));
    for (const r of rects) {
      for (let i = 0; i < nx; i++) {
        const cx = (xs[i] + xs[i + 1]) / 2;
        if (cx <= r.x1 || cx >= r.x2) continue;
        for (let j = 0; j < nz; j++) {
          const cz = (zs[j] + zs[j + 1]) / 2;
          if (cz > r.z1 && cz < r.z2) filled[j][i] = 1;
        }
      }
    }
    return { xs, zs, filled };
  }

  // 门槛 / 过门石矩形整块位于墙体覆盖带内，其吊顶由两侧房间延伸覆盖，
  // 否则会与房间吊顶重叠、底面共面闪烁。
  // 必须要求矩形完整落在墙厚范围内：只比中心点会让大房间的中心恰好压在
  // 某道墙中心线上时被误判成门槛，整间房失去吊顶。
  // 沿墙长方向只要求相交：门洞可能横跨两段同线墙体（如走廊通客厅的门洞），
  // 这种矩形并不被任一段墙完整覆盖，必须自己参与屋顶。
  const wallBandOf = (x1, x2, z1, z2) => {
    const eps = 0.02;
    const b = wallBands.find((e) => (e.o === 'v'
      ? x1 >= e.c - e.half - eps && x2 <= e.c + e.half + eps && z2 > e.s && z1 < e.e
      : z1 >= e.c - e.half - eps && z2 <= e.c + e.half + eps && x2 > e.s && x1 < e.e));
    if (!b) return null;
    const s = b.o === 'v' ? z1 : x1;
    const e = b.o === 'v' ? z2 : x2;
    return { covered: s >= b.s - eps && e <= b.e + eps, axis: b.o };
  };
  const DOOR_PAD = 0.05;

  for (const f of FLOORS) {
    const x1 = mx(f.x1);
    const x2 = mx(f.x2);
    const z1 = mz(f.z1);
    const z2 = mz(f.z2);
    const w = x2 - x1;
    const d = z2 - z1;
    const mat = createFloorMaterial(f.mat, w, d);
    const mesh = box(w, 0.08, d, mat, (x1 + x2) / 2, -0.04, (z1 + z2) / 2, { cast: false });
    mesh.name = 'floor';
    mesh.userData.roomId = f.room;
    mesh.userData.floorSize = { w, d };
    mesh.userData.floorRect = { x1, z1, x2, z2 };
    floorMeshes.push(mesh);

    // 门槛 / 过门石：整块落在同一段墙内时由墙体投影覆盖；
    // 横跨两段同线墙之间的门洞时自己参与屋顶，并沿洞口方向外探，
    // 盖住墙体端头吸附让出的那点细缝
    const band = wallBandOf(x1, x2, z1, z2);
    if (!band) coverRects.push({ x1, z1, x2, z2 });
    else if (!band.covered) {
      coverRects.push(band.axis === 'v'
        ? { x1, z1: z1 - DOOR_PAD, x2, z2: z2 + DOOR_PAD }
        : { x1: x1 - DOOR_PAD, z1, x2: x2 + DOOR_PAD, z2 });
    }
  }

  for (const b of wallBands) {
    if (b.o === 'v') coverRects.push({ x1: b.c - b.half, x2: b.c + b.half, z1: b.s, z2: b.e });
    else coverRects.push({ x1: b.s, x2: b.e, z1: b.c - b.half, z2: b.c + b.half });
  }

  // 飘窗凸出体量也并入屋顶：从墙外表面盖到飘窗外缘，
  // 室外看飘窗被同一块屋顶压住，与主体墙面、屋顶齐平收口
  for (const bay of BAYS) {
    const wall = wallsGeo.find((w) => w.openings.some(
      (op) => (bay.side === 'west' ? w.o === 'v' : w.o === 'h') && op.from === (bay.z0 ?? bay.x0) && op.bay,
    ));
    if (!wall) continue;
    const t = wall.t / PX_PER_M;
    const depth = bay.depth / PX_PER_M;
    if (bay.side === 'west') {
      const outerX = mx(wall.at) - t / 2;
      // 内端埋进墙厚半个厚度，窗台板嵌在墙内的部分也归屋顶覆盖（并集去重）
      coverRects.push({ x1: outerX - depth, x2: outerX + t / 2, z1: mz(bay.zo0), z2: mz(bay.zo1) });
    } else {
      const outerZ = mz(wall.at) + t / 2;
      coverRects.push({ x1: mx(bay.xo0), x2: mx(bay.xo1), z1: outerZ - t / 2, z2: outerZ + depth });
    }
  }

  coverRects.push({
    x1: eastWallX - eastWallT / 2, x2: eastWallX + eastWallT / 2,
    z1: mz(2157), z2: mz(2470),
  });

  // 屋顶整块生成：只保留并集轮廓的顶面、底面与外侧立面。
  // 若按分块盒子拼，相邻分块之间的内部侧面会在阴影贴图里沿拼缝投出分割线。
  // 顶面与外侧立面用墙面材质（与外墙一致），底面沿用室内哑光顶面材质。
  function buildRoof({ xs, zs, filled }) {
    const y0 = WALL_H;
    const y1 = WALL_H + 0.1;
    const pos = [];
    const nor = [];
    const uv = [];
    const quad = (p1, p2, p3, p4, n, t1, t2, t3, t4) => {
      pos.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
      for (let k = 0; k < 6; k++) nor.push(...n);
      uv.push(...t1, ...t2, ...t3, ...t1, ...t3, ...t4);
    };
    // 与墙面同一套 UV 尺度，屋顶贴图与外墙连续
    const u = (v) => v / WALL_TEX_METERS;

    for (let j = 0; j < filled.length; j++) {
      for (let i = 0; i < filled[j].length; i++) {
        if (!filled[j][i]) continue;
        const x1 = xs[i], x2 = xs[i + 1], z1 = zs[j], z2 = zs[j + 1];
        quad([x1, y1, z1], [x1, y1, z2], [x2, y1, z2], [x2, y1, z1], [0, 1, 0],
          [u(x1), u(z1)], [u(x1), u(z2)], [u(x2), u(z2)], [u(x2), u(z1)]);
        // 外立面只在并集边界生成，内部不留分块侧壁
        if (i === 0 || !filled[j][i - 1]) quad(
          [x1, y0, z1], [x1, y0, z2], [x1, y1, z2], [x1, y1, z1], [-1, 0, 0],
          [u(z1), u(y0)], [u(z2), u(y0)], [u(z2), u(y1)], [u(z1), u(y1)]);
        if (i === filled[j].length - 1 || !filled[j][i + 1]) quad(
          [x2, y0, z2], [x2, y0, z1], [x2, y1, z1], [x2, y1, z2], [1, 0, 0],
          [u(z2), u(y0)], [u(z1), u(y0)], [u(z1), u(y1)], [u(z2), u(y1)]);
        if (j === 0 || !filled[j - 1][i]) quad(
          [x2, y0, z1], [x1, y0, z1], [x1, y1, z1], [x2, y1, z1], [0, 0, -1],
          [u(x2), u(y0)], [u(x1), u(y0)], [u(x1), u(y1)], [u(x2), u(y1)]);
        if (j === filled.length - 1 || !filled[j + 1][i]) quad(
          [x1, y0, z2], [x2, y0, z2], [x2, y1, z2], [x1, y1, z2], [0, 0, 1],
          [u(x1), u(y0)], [u(x2), u(y0)], [u(x2), u(y1)], [u(x1), u(y1)]);
      }
    }
    const shellVerts = pos.length / 3;

    for (let j = 0; j < filled.length; j++) {
      for (let i = 0; i < filled[j].length; i++) {
        if (!filled[j][i]) continue;
        const x1 = xs[i], x2 = xs[i + 1], z1 = zs[j], z2 = zs[j + 1];
        quad([x1, y0, z1], [x2, y0, z1], [x2, y0, z2], [x1, y0, z2], [0, -1, 0],
          [u(x1), u(z1)], [u(x2), u(z1)], [u(x2), u(z2)], [u(x1), u(z2)]);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.addGroup(0, shellVerts, 0);
    geo.addGroup(shellVerts, pos.length / 3 - shellVerts, 1);
    const roof = new THREE.Mesh(geo, [roofMat, ceilMat]);
    roof.name = 'roof';
    roof.castShadow = true;
    roof.receiveShadow = true;
    roof.userData.overviewCeiling = true;
    root.add(roof);
  }

  buildRoof(buildCoverGrid(coverRects));

  // ---------- 墙体 ----------

  for (const w of wallsGeo) {
    const t = w.t / PX_PER_M;
    const o = w.o;
    const a0 = o === 'v' ? mz(w.from) : mx(w.from);
    const a1 = o === 'v' ? mz(w.to) : mx(w.to);
    const c = o === 'v' ? mx(w.at) : mz(w.at);
    // 洗手台凹口南侧墙：支持半封闭矮墙，记录原始截面供运行时改高度
    const isNiche = o === 'h' && w.at === 1306 && w.from === 1138;

    // 踢脚线端头合并：可见交线在支承墙外表面，端头只到中心线会被支承墙
    // 从内表面埋住，留下一段墙厚宽的缺口； covered 侧延伸到支承墙远表面埋死，
    // 凸侧包过拐角到远表面+踢脚厚，端面与另一条踢脚外表面齐平，对方端头埋在其后
    const off = t / 2 + 0.007;
    const junction = (endPx) => {
      for (const p of wallsGeo) {
        if (p.o === w.o) continue;
        if (w.at < p.from - 1 || w.at > p.to + 1) continue;
        if (Math.abs(endPx - p.at) > p.t / 2 + 1) continue;
        return p;
      }
      return null;
    };
    const endAdj = (p, isFrom, side) => {
      if (!p) return null;
      const pc = p.o === 'v' ? mx(p.at) : mz(p.at);
      const ph = p.t / 2 / PX_PER_M;
      if (isFrom) return pc - ph;
      const lo = c + side * off - 0.007;
      const hi = c + side * off + 0.007;
      const p0 = p.o === 'v' ? mz(p.from) : mx(p.from);
      const p1 = p.o === 'v' ? mz(p.to) : mx(p.to);
      return lo >= p0 - 1e-4 && hi <= p1 + 1e-4 ? pc + ph : pc + ph + 0.014;
    };
    const jFrom = junction(w.from);
    const jTo = junction(w.to);
    const fromAdj = [endAdj(jFrom, true, -1), endAdj(jFrom, true, 1)];
    const toAdj = [endAdj(jTo, false, -1), endAdj(jTo, false, 1)];

    const seg = (s, e, y0, y1, collide) => {
      const len = e - s;
      if (len < 1e-4) return;
      for (const [ss, se] of splitByJunctions(o, c, s, e)) {
        const slen = se - ss;
        if (slen < 1e-4) continue;
        const mesh = o === 'v'
          ? box(t, y1 - y0, slen, wallMat, c, (y0 + y1) / 2, (ss + se) / 2)
          : box(slen, y1 - y0, t, wallMat, (ss + se) / 2, (y0 + y1) / 2, c);
        scaleWallUVs(mesh.geometry, o === 'v' ? t : slen, y1 - y0, o === 'v' ? slen : t);
        const smid = (ss + se) / 2;
        mesh.userData.wallSides = o === 'v'
          ? { axis: 'v', plus: roomAt(c + ROOM_PROBE, smid), minus: roomAt(c - ROOM_PROBE, smid) }
          : { axis: 'h', plus: roomAt(smid, c + ROOM_PROBE), minus: roomAt(smid, c - ROOM_PROBE) };
        wallMeshes.push(mesh);
        if (isNiche) {
          mesh.userData.niche = { sx: slen, sz: t };
          nicheMeshes.push(mesh);
        }
      }
      // 踢脚线
      if (y0 < 0.01) {
        const s0 = s === a0 && fromAdj[0] != null ? fromAdj[0] : s;
        const s1 = s === a0 && fromAdj[1] != null ? fromAdj[1] : s;
        const e0 = e === a1 && toAdj[0] != null ? toAdj[0] : e;
        const e1 = e === a1 && toAdj[1] != null ? toAdj[1] : e;
        const m0 = (s0 + e0) / 2;
        const m1 = (s1 + e1) / 2;
        if (o === 'v') {
          box(0.014, 0.09, e0 - s0, doorFrameMat, c - off, 0.045, m0).userData.surface = 'baseboard';
          box(0.014, 0.09, e1 - s1, doorFrameMat, c + off, 0.045, m1).userData.surface = 'baseboard';
        } else {
          box(e0 - s0, 0.09, 0.014, doorFrameMat, m0, 0.045, c - off).userData.surface = 'baseboard';
          box(e1 - s1, 0.09, 0.014, doorFrameMat, m1, 0.045, c + off).userData.surface = 'baseboard';
        }
      }
      if (collide) {
        if (o === 'v') addCollider(c - t / 2, c + t / 2, s, e);
        else addCollider(s, e, c - t / 2, c + t / 2);
      }
    };

    const ops = w.openings
      .map((op) => ({
        ...op,
        a0: o === 'v' ? mz(op.from) : mx(op.from),
        a1: o === 'v' ? mz(op.to) : mx(op.to),
      }))
      .sort((p, q) => p.a0 - q.a0);

    let cursor = a0;
    for (const op of ops) {
      if (op.a0 > cursor) seg(cursor, op.a0, 0, WALL_H, true);
      if (op.sill > 0) seg(op.a0, op.a1, 0, op.sill, true);
      if (op.top < WALL_H) seg(op.a0, op.a1, op.top, WALL_H, false);

      if (op.kind === 'window' && !op.bay) addWindow(o, w, op);
      if (op.kind === 'door') addDoor(o, w, op);
      if (op.kind === 'slider') addSlider(o, w, op);
      if (op.kind === 'vent') addVent(o, w, op);

      cursor = Math.max(cursor, op.a1);
    }
    if (cursor < a1) seg(cursor, a1, 0, WALL_H, true);
  }

  // Shadow maps can sample between two otherwise connected wall boxes at a
  // T/L junction. Add an invisible solid only where both walls are physically
  // present, with a small overlap to seal sub-texel gaps in direct sunlight.
  function wallSolidIntervals(w, alongPx) {
    let intervals = [[0, WALL_H]];
    for (const op of w.openings) {
      if (alongPx < op.from || alongPx > op.to) continue;
      const openingBottom = op.sill ?? 0;
      const openingTop = op.top ?? WALL_H;
      intervals = intervals.flatMap(([lo, hi]) => {
        const pieces = [];
        if (openingBottom > lo) pieces.push([lo, Math.min(openingBottom, hi)]);
        if (openingTop < hi) pieces.push([Math.max(openingTop, lo), hi]);
        return pieces.filter(([a, b]) => b - a > 0.01);
      });
    }
    return intervals;
  }

  for (const v of wallsGeo) {
    if (v.o !== 'v') continue;
    for (const h of wallsGeo) {
      if (h.o !== 'h') continue;
      const xPx = v.at;
      const zPx = h.at;
      if (xPx < h.from || xPx > h.to || zPx < v.from || zPx > v.to) continue;

      const solidV = wallSolidIntervals(v, zPx);
      const solidH = wallSolidIntervals(h, xPx);
      for (const [v0, v1] of solidV) {
        for (const [h0, h1] of solidH) {
          const y0 = Math.max(v0, h0);
          const y1 = Math.min(v1, h1);
          if (y1 - y0 <= 0.01) continue;
          const blocker = new THREE.Mesh(
            new THREE.BoxGeometry((v.t + 4) / PX_PER_M, y1 - y0, (h.t + 4) / PX_PER_M),
            doorShadowBlockerMat,
          );
          blocker.position.set(mx(xPx), (y0 + y1) / 2, mz(zPx));
          blocker.castShadow = true;
          blocker.raycast = () => {};
          root.add(blocker);
        }
      }
    }
  }

  // 洗手台侧墙：半封闭=可调矮墙，全封闭=到顶实墙
  const nicheWall = {
    set({ semi, height }) {
      const h = semi ? Math.min(2.6, Math.max(0.6, height)) : WALL_H;
      for (const mesh of nicheMeshes) {
        const { sx, sz } = mesh.userData.niche;
        mesh.geometry.dispose();
        mesh.geometry = new THREE.BoxGeometry(sx, h, sz);
        scaleWallUVs(mesh.geometry, sx, h, sz);
        mesh.position.y = h / 2;
      }
      invalidateShadows();
    },
  };

  // 阳台推拉门：可整体拆除留门洞，拆除后隐藏几何并放开碰撞与交互
  const balconyDoor = {
    refresh: null,
    setPresent(present) {
      for (const s of sliders) s.setPresent(present);
      balconyDoor.refresh?.();
    },
    setOpening(p) {
      for (const s of sliders) s.setOpening(p);
    },
  };

  // ---------- 通风道 ----------

  for (const s of SHAFTS) {
    const x1 = mx(s.x1);
    const x2 = mx(s.x2);
    const z1 = mz(s.z1);
    const z2 = mz(s.z2);
    const mesh = box(x2 - x1, WALL_H, z2 - z1, wallMat, (x1 + x2) / 2, WALL_H / 2, (z1 + z2) / 2);
    scaleWallUVs(mesh.geometry, x2 - x1, WALL_H, z2 - z1);
    mesh.userData.wallSides = { plus: s.room, minus: s.room };
    wallMeshes.push(mesh);
    addCollider(x1, x2, z1, z2);
  }

  // ---------- 窗 ----------

  function addWindow(o, w, op) {
    const c = o === 'v' ? mx(w.at) : mz(w.at);
    const depth = w.t / PX_PER_M + 0.02;
    const mid = (op.a0 + op.a1) / 2;
    const span = op.a1 - op.a0;
    const h = op.top - op.sill;
    const yMid = (op.sill + op.top) / 2;
    const childStart = root.children.length;

    const bar = (ac, len, y, hh) => {
      if (o === 'v') box(depth, hh, len, frameMat, c, y, ac);
      else box(len, hh, depth, frameMat, ac, y, c);
    };

    bar(mid, span, op.sill + 0.03, 0.06);
    bar(mid, span, op.top - 0.03, 0.06);
    bar(op.a0 + 0.035, 0.07, yMid, h);
    bar(op.a1 - 0.035, 0.07, yMid, h);

    const mullions = span > 1.7 ? 2 : span > 1.0 ? 1 : 0;
    for (let i = 1; i <= mullions; i++) bar(op.a0 + (span * i) / (mullions + 1), 0.05, yMid, h);

    if (o === 'v') box(0.016, h - 0.1, span - 0.1, glassMat, c, yMid, mid, { cast: false, receive: false });
    else box(span - 0.1, h - 0.1, 0.016, glassMat, mid, yMid, c, { cast: false, receive: false });

    if (o === 'v') box(depth + 0.16, 0.035, span + 0.14, doorFrameMat, c, op.sill - 0.017, mid);
    else box(span + 0.14, 0.035, depth + 0.16, doorFrameMat, mid, op.sill - 0.017, c);

    // 给拾取器留下语义标签：窗框 / 窗玻璃
    for (let i = childStart; i < root.children.length; i++) {
      const m = root.children[i];
      if (m.isMesh) m.userData.surface = m.material === glassMat ? 'window-glass' : 'window-frame';
    }
  }

  // ---------- 排气道风口（百叶，不采光） ----------

  function addVent(o, w, op) {
    const c = o === 'v' ? mx(w.at) : mz(w.at);
    const t = w.t / PX_PER_M;
    const depth = t + 0.02;
    const mid = (op.a0 + op.a1) / 2;
    const span = op.a1 - op.a0;
    const h = op.top - op.sill;
    const yMid = (op.sill + op.top) / 2;

    const bar = (ac, len, y, hh) => {
      if (o === 'v') box(depth, hh, len, frameMat, c, y, ac, { parent: ventGroup });
      else box(len, hh, depth, frameMat, ac, y, c, { parent: ventGroup });
    };

    // 外框
    bar(mid, span, op.sill + 0.03, 0.06);
    bar(mid, span, op.top - 0.03, 0.06);
    bar(op.a0 + 0.035, 0.07, yMid, h);
    bar(op.a1 - 0.035, 0.07, yMid, h);

    // 横向百叶叶片
    const n = Math.max(4, Math.round(h / 0.12));
    for (let i = 1; i < n; i++) {
      const y = op.sill + (h * i) / n;
      if (o === 'v') box(depth * 0.8, 0.02, span - 0.08, metalMat, c, y, mid, { parent: ventGroup });
      else box(span - 0.08, 0.02, depth * 0.8, metalMat, mid, y, c, { parent: ventGroup });
    }

    ventGroup.traverse((m) => {
      if (m.isMesh) m.userData.surface = 'window-frame';
    });

    // 关闭态补板：与相邻墙段同材质、同墙样式，看起来是整面实墙
    ventInfill = o === 'v'
      ? box(t, h, span, wallMat, c, yMid, mid)
      : box(span, h, t, wallMat, mid, yMid, c);
    scaleWallUVs(ventInfill.geometry, o === 'v' ? t : span, h, o === 'v' ? span : t);
    ventInfill.userData.wallSides = o === 'v'
      ? { axis: 'v', plus: roomAt(c + ROOM_PROBE, mid), minus: roomAt(c - ROOM_PROBE, mid) }
      : { axis: 'h', plus: roomAt(mid, c + ROOM_PROBE), minus: roomAt(mid, c - ROOM_PROBE) };
    wallMeshes.push(ventInfill);
  }

  // ---------- 门 ----------

  function addDoor(o, w, op) {
    const c = o === 'v' ? mx(w.at) : mz(w.at);
    const t = w.t / PX_PER_M;
    const mid = (op.a0 + op.a1) / 2;
    const span = op.a1 - op.a0;
    const top = op.top;
    const jambW = 0.05;
    const childStart = root.children.length;

    const jamb = (ac) => {
      if (o === 'v') box(t + 0.02, top, jambW, doorFrameMat, c, top / 2, ac);
      else box(jambW, top, t + 0.02, doorFrameMat, ac, top / 2, c);
    };
    jamb(op.a0 + jambW / 2);
    jamb(op.a1 - jambW / 2);
    if (o === 'v') box(t + 0.02, 0.06, span, doorFrameMat, c, top - 0.03, mid);
    else box(span, 0.06, t + 0.02, doorFrameMat, mid, top - 0.03, c);

    const hingeAtA = op.hinge !== 'b';
    const dir = hingeAtA ? 1 : -1;
    const hingeX = o === 'v' ? c : hingeAtA ? op.a0 : op.a1;
    const hingeZ = o === 'v' ? (hingeAtA ? op.a0 : op.a1) : c;

    const baseYaw = o === 'h'
      ? (dir > 0 ? 0 : Math.PI)
      : (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    const swing = THREE.MathUtils.degToRad(op.angle ?? 65);
    const closedYaw = baseYaw;
    const openYaw = baseYaw + swing;

    const group = new THREE.Group();
    group.position.set(hingeX, 0, hingeZ);
    group.rotation.y = closedYaw;
    root.add(group);

    // 关闭时门扇完整覆盖门洞，门侧、门头与地面均不留缝。
    const leafW = span;
    // 门扇底部压入地面 4cm，避免地板与门扇恰好共面时出现细缝漏光。
    const leafH = top + 0.04;
    const leafMat = op.style === 'entry' ? entryDoorMat : doorMat;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.045), leafMat);
    leaf.position.set(leafW / 2, (top - 0.04) / 2, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    group.add(leaf);

    // 阴影贴图在门洞边缘可能采样漏光；这个不可见遮光体覆盖门扇与门框厚度，随门一起转动。
    const shadowBlocker = new THREE.Mesh(
      new THREE.BoxGeometry(span + 0.1, top + 0.06, t + 0.02),
      doorShadowBlockerMat,
    );
    shadowBlocker.position.set(span / 2, top / 2, 0);
    shadowBlocker.castShadow = true;
    // 用默认太阳阴影图层保证参与投影；材质不写颜色/深度，且不参与拾取。
    shadowBlocker.raycast = () => {};
    group.add(shadowBlocker);

    if (op.style === 'entry') {
      const upper = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.64, (top - 0.08) * 0.34, 0.012), new THREE.MeshStandardMaterial({ color: 0x3a2b21, roughness: 0.56 }));
      upper.position.set(leafW / 2, (top - 0.08) * 0.68, 0.029);
      group.add(upper);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.64, (top - 0.08) * 0.36, 0.012), new THREE.MeshStandardMaterial({ color: 0x3a2b21, roughness: 0.56 }));
      lower.position.set(leafW / 2, (top - 0.08) * 0.29, 0.029);
      group.add(lower);
    } else {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.6, (top - 0.08) * 0.56, 0.012), doorPanelMat);
      panel.position.set(leafW / 2, (top - 0.08) * 0.52, 0.029);
      group.add(panel);
    }

    // 把手（两侧）
    const metalDark = new THREE.MeshStandardMaterial({ color: 0x8f8c86, roughness: 0.42, metalness: 0.85 });
    for (const side of [1, -1]) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 12), metalDark);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(leafW - 0.1, 1.02, side * 0.055);
      group.add(handle);
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 16), metalDark);
      rose.rotation.x = Math.PI / 2;
      rose.position.set(leafW - 0.1, 1.02, side * 0.026);
      group.add(rose);
    }

    // 关门时挡住门洞，开门后放行
    const wallT = w.t / PX_PER_M;
    const collider = o === 'v'
      ? addCollider(c - wallT / 2, c + wallT / 2, op.a0, op.a1)
      : addCollider(op.a0, op.a1, c - wallT / 2, c + wallT / 2);

    let yaw = closedYaw;
    let targetYaw = closedYaw;
    const record = {
      kind: 'door',
      open: false,
      roots: [group],
      toggle() {
        record.open = !record.open;
        targetYaw = record.open ? openYaw : closedYaw;
        if (record.open) collider.enabled = false;
      },
      update(dt) {
        if (yaw !== targetYaw) invalidateShadows();
        if (Math.abs(targetYaw - yaw) < 1e-3) {
          if (yaw !== targetYaw) {
            yaw = targetYaw;
            group.rotation.y = yaw;
          }
          if (!record.open) collider.enabled = true;
          return;
        }
        yaw += (targetYaw - yaw) * Math.min(1, dt * 7);
        group.rotation.y = yaw;
      },
    };
    group.userData.interact = record;
    interactions.push(record);

    // 拾取器语义标签：门套（门扇本身通过 interact 记录识别为“门”）
    for (let i = childStart; i < root.children.length; i++) {
      const m = root.children[i];
      if (m.isMesh && m.material === doorFrameMat) m.userData.surface = 'door-frame';
    }
  }

  // ---------- 推拉门 ----------

  function addSlider(o, w, op) {
    const c = o === 'v' ? mx(w.at) : mz(w.at);
    const depth = w.t / PX_PER_M + 0.02;
    const mid = (op.a0 + op.a1) / 2;
    const span = op.a1 - op.a0;
    const h = op.top;
    const panelW = span / 2;
    const yMid = h / 2;

    const group = new THREE.Group();
    root.add(group);
    const bar = (ac, len, y, hh) => {
      if (o === 'v') box(depth, hh, len, frameMat, c, y, ac, { parent: group });
      else box(len, hh, depth, frameMat, ac, y, c, { parent: group });
    };
    bar(mid, span, 0.03, 0.06);
    bar(mid, span, h - 0.03, 0.06);
    bar(op.a0 + 0.03, 0.06, yMid, h);
    bar(op.a1 - 0.03, 0.06, yMid, h);

    const panels = [];
    for (let i = 0; i < 2; i++) {
      const ac = op.a0 + panelW * (i + 0.5);
      const pc = c + (i === 0 ? -1 : 1) * 0.03;
      const panel = new THREE.Group();
      group.add(panel);
      panels.push(panel);

      const frame = (a, y, hh, len) => {
        if (o === 'v') box(0.06, hh, len, frameMat, pc, y, a, { parent: panel });
        else box(len, hh, 0.06, frameMat, a, y, pc, { parent: panel });
      };
      // 面板边框
      if (o === 'v') {
        frame(ac - panelW / 2 + 0.03, yMid, h - 0.1, 0.05);
        frame(ac + panelW / 2 - 0.03, yMid, h - 0.1, 0.05);
        frame(ac, 0.1, 0.05, panelW - 0.06);
        frame(ac, h - 0.09, 0.05, panelW - 0.06);
        box(0.016, h - 0.2, panelW - 0.12, glassMat, pc, yMid, ac, { cast: false, receive: false, parent: panel });
      } else {
        frame(ac - panelW / 2 + 0.03, yMid, h - 0.1, 0.05);
        frame(ac + panelW / 2 - 0.03, yMid, h - 0.1, 0.05);
        frame(ac, 0.1, 0.05, panelW - 0.06);
        frame(ac, h - 0.09, 0.05, panelW - 0.06);
        box(panelW - 0.12, h - 0.2, 0.016, glassMat, ac, yMid, pc, { cast: false, receive: false, parent: panel });
      }
    }

    // 右扇向左滑到左扇后面，开启后只剩左半幅遮挡
    const wallT = w.t / PX_PER_M;
    const collider = o === 'v'
      ? addCollider(c - wallT / 2, c + wallT / 2, op.a0, op.a1)
      : addCollider(op.a0, op.a1, c - wallT / 2, c + wallT / 2);

    const slide = o === 'v' ? 'z' : 'x';
    let progress = 0;
    let target = 0;

    const applyProgress = (p) => {
      panels[1].position[slide] = -panelW * p;
      const edge = op.a1 - panelW * p;
      if (o === 'v') setColliderRect(collider, c - wallT / 2, c + wallT / 2, op.a0, edge);
      else setColliderRect(collider, op.a0, edge, c - wallT / 2, c + wallT / 2);
    };

    const record = {
      kind: 'slider',
      open: false,
      enabled: true,
      roots: panels,
      toggle() {
        record.open = !record.open;
        target = record.open ? 1 : 0;
      },
      setOpening(p) {
        target = Math.min(1, Math.max(0, p));
        record.open = target > 0.5;
      },
      update(dt) {
        if (progress === target) return;
        const step = dt * 1.5;
        progress = target > progress
          ? Math.min(target, progress + step)
          : Math.max(target, progress - step);
        const eased = progress * progress * (3 - 2 * progress);
        applyProgress(eased);
        invalidateShadows();
      },
    };
    for (const panel of panels) panel.userData.interact = record;
    interactions.push(record);

    sliders.push({
      axis: o,
      mid,
      setPresent(present) {
        group.visible = present;
        collider.enabled = present;
        record.enabled = present;
        if (!present) {
          record.open = false;
          target = 0;
          progress = 0;
          applyProgress(0);
        }
        invalidateShadows();
      },
      setOpening(p) {
        if (group.visible) record.setOpening(p);
      },
    });
  }

  // ---------- 飘窗 ----------

  const pierDone = new Set();
  for (const bay of BAYS) {
    addBay(bay);
  }

  // 飘窗玻璃分格：田字 4 格（上排高、下排矮），室内视角右侧上格为向外平开窗
  function addBayPanes({ axis, plane, a0, a1, y0, y1 }) {
    const mid = (a0 + a1) / 2;
    const paneW = (a1 - a0) / 2;
    const yMid = (y0 + y1) / 2;
    const barY = y0 + 0.6;
    const lowTop = barY - 0.025;
    const upBot = barY + 0.025;
    const upTop = y1 - 0.06;
    const frameBar = (sx, sy, sz, x, y, z, parent = root) => box(sx, sy, sz, frameMat, x, y, z, { parent });

    // 三道竖梃（两端 + 中线）贯穿全高，一道水平中梃分出上下两排
    for (const ac of [a0, mid, a1]) {
      if (axis === 'z') frameBar(0.06, y1 - y0, 0.06, plane, yMid, ac);
      else frameBar(0.06, y1 - y0, 0.06, ac, yMid, plane);
    }
    if (axis === 'z') frameBar(0.06, 0.05, a1 - a0 + 0.06, plane, barY, mid);
    else frameBar(a1 - a0 + 0.06, 0.05, 0.06, mid, barY, plane);

    // 固定玻璃：下排两格 + 上排左格（两端略嵌入框条，避免透缝）
    const fixed = (ac, yc, hh) => {
      if (axis === 'z') box(0.012, hh, paneW - 0.02, glassMat, plane, yc, ac, { cast: false, receive: false });
      else box(paneW - 0.02, hh, 0.012, glassMat, ac, yc, plane, { cast: false, receive: false });
    };
    const lowMid = (y0 + 0.06 + lowTop) / 2;
    fixed(a0 + paneW / 2, lowMid, lowTop - y0 - 0.04);
    fixed(a1 - paneW / 2, lowMid, lowTop - y0 - 0.04);
    fixed(a1 - paneW / 2, (upBot + upTop) / 2, upTop - upBot + 0.02);

    // 平开扇：室内视角右侧上格，铰接在该格外侧竖梃，向外旋出 60°
    const leafW = paneW - 0.06;
    const leafH = upTop - upBot - 0.02;
    const leafY = upBot + 0.01;
    const leafMidY = leafY + leafH / 2;
    const group = new THREE.Group();
    if (axis === 'z') group.position.set(plane, 0, a0 + 0.03);
    else group.position.set(a0 + 0.03, 0, plane);
    root.add(group);

    const sx = axis === 'z' ? 0.03 : 0.035;
    const sz = axis === 'z' ? 0.035 : 0.03;
    for (const u of [0.0175, leafW - 0.0175]) {
      if (axis === 'z') frameBar(sx, leafH, sz, 0, leafMidY, u, group);
      else frameBar(sx, leafH, sz, u, leafMidY, 0, group);
    }
    for (const y of [leafY + 0.0175, leafY + leafH - 0.0175]) {
      if (axis === 'z') frameBar(sx, 0.035, leafW, 0, y, leafW / 2, group);
      else frameBar(leafW, 0.035, sz, leafW / 2, y, 0, group);
    }
    if (axis === 'z') {
      box(0.012, leafH - 0.06, leafW - 0.06, glassMat, 0, leafMidY, leafW / 2, { cast: false, receive: false, parent: group });
    } else {
      box(leafW - 0.06, leafH - 0.06, 0.012, glassMat, leafW / 2, leafMidY, 0, { cast: false, receive: false, parent: group });
    }

    const swing = THREE.MathUtils.degToRad(60);
    const record = {
      kind: 'window',
      open: false,
      roots: [group],
      toggle() {
        record.open = !record.open;
      },
      update(dt) {
        const target = record.open ? -swing : 0;
        const cur = group.rotation.y;
        if (Math.abs(target - cur) > 1e-3) {
          group.rotation.y = cur + (target - cur) * Math.min(1, dt * 6);
          invalidateShadows();
        }
      },
    };
    group.userData.interact = record;
    interactions.push(record);
  }

  function addBay(bay) {
    const wall = wallsGeo.find(
      (w) => w.openings.some((op) => (bay.side === 'west' ? w.o === 'v' : w.o === 'h') && op.from === (bay.z0 ?? bay.x0) && op.bay),
    );
    if (!wall) return;
    const t = wall.t / PX_PER_M;
    const depth = bay.depth / PX_PER_M;
    const fw = 0.06;

    if (bay.side === 'west') {
      const c = mx(wall.at);
      const outerX = c - t / 2;
      const bayOuter = outerX - depth;
      const z0 = mz(bay.z0);
      const z1 = mz(bay.z1);
      const midZ = (z0 + z1) / 2;
      const span = z1 - z0;
      const zo0 = mz(bay.zo0);
      const zo1 = mz(bay.zo1);
      const mouth = zo1 - zo0;
      const mouthMid = (zo0 + zo1) / 2;
      const tw = BAY_TW / PX_PER_M;

      // 台面 / 顶板（顶板盖住整个口，含机位；顶面与屋顶底面齐平）
      box(depth + 0.15, 0.08, span, doorFrameMat, (outerX + bayOuter) / 2 + 0.05, bay.sill - 0.04, midZ);
      // 顶板外露的檐口与屋顶同样用墙面材质，室外看飘窗顶部与墙体一致
      const bayTop = box(depth + 0.15, 0.08, mouth, roofMat, (outerX + bayOuter) / 2 + 0.05, WALL_H - 0.04, mouthMid);
      scaleWallUVs(bayTop.geometry, depth + 0.15, 0.08, mouth);

      // 外侧四扇窗：五道竖梃分出 4 块玻璃，中间两扇为向外开启的平开扇
      const gx = bayOuter + 0.035;
      const gSpan = span + tw;
      box(fw, 0.06, gSpan, frameMat, gx, bay.sill + 0.03, midZ);
      box(fw, 0.06, gSpan, frameMat, gx, bay.top - 0.03, midZ);
      addBayPanes({ axis: 'z', plane: gx, a0: z0 + 0.035, a1: z1 - 0.035, y0: bay.sill, y1: bay.top });

      // 两侧薄虚墙＋空心机位（户型图）：区间两端各一道薄墙，
      // 机位正面薄板与窗框齐平；薄墙内端埋入房屋墙 5cm
      const px0 = bayOuter + 0.007;
      const px1 = outerX + 0.05;
      const key = `west|${zo0.toFixed(3)}|${zo1.toFixed(3)}`;
      if (!pierDone.has(key)) {
        pierDone.add(key);
        for (const [za, zb] of [[zo0, zo0 + tw], [zo1 - tw, zo1]]) {
          const fin = box(px1 - px0, WALL_H, zb - za, wallMat, (px0 + px1) / 2, WALL_H / 2, (za + zb) / 2);
          scaleWallUVs(fin.geometry, px1 - px0, WALL_H, zb - za);
        }
        for (const [za, zb] of [[zo0 + tw, z0 - tw / 2], [z1 + tw / 2, zo1 - tw]]) {
          const panel = box(tw, WALL_H, zb - za, wallMat, px0 + tw / 2, WALL_H / 2, (za + zb) / 2);
          scaleWallUVs(panel.geometry, tw, WALL_H, zb - za);
        }
      }
      // 玻璃上端到凸盒顶的正面封板
      box(tw, WALL_H - bay.top, gSpan, wallMat, px0 + tw / 2, (bay.top + WALL_H) / 2, midZ);
      // 洞口两侧封墙：从地面到天花补齐，避免两侧留出空洞
      const sideDepth = px1 - px0;
      for (const zc of [z0 - tw / 2 + 0.002, z1 + tw / 2 - 0.002]) {
        const side = box(sideDepth, WALL_H, tw, wallMat,
          (px0 + px1) / 2, WALL_H / 2, zc);
        scaleWallUVs(side.geometry, sideDepth, WALL_H, tw);
      }
      // 窗顶以上填实，顶部同样不留空腔
      const fillDepth = px1 - (px0 + tw);
      const fillTop = WALL_H - 0.08;
      const fill = box(fillDepth, fillTop - bay.top, mouth, wallMat,
        (px0 + tw + px1) / 2, (bay.top + fillTop) / 2, mouthMid);
      scaleWallUVs(fill.geometry, fillDepth, fillTop - bay.top, mouth);
    } else {
      const c = mz(wall.at);
      const outerZ = c + t / 2;
      const bayOuter = outerZ + depth;
      const x0 = mx(bay.x0);
      const x1 = mx(bay.x1);
      const midX = (x0 + x1) / 2;
      const span = x1 - x0;
      const xo0 = mx(bay.xo0);
      const xo1 = mx(bay.xo1);
      const mouth = xo1 - xo0;
      const mouthMid = (xo0 + xo1) / 2;
      const tw = BAY_TW / PX_PER_M;

      box(span, 0.08, depth + 0.15, doorFrameMat, midX, bay.sill - 0.04, (outerZ + bayOuter) / 2 + 0.05);
      const bayTopSlab = box(mouth, 0.08, depth + 0.15, roofMat, mouthMid, WALL_H - 0.04, (outerZ + bayOuter) / 2 + 0.05);
      scaleWallUVs(bayTopSlab.geometry, mouth, 0.08, depth + 0.15);

      const gz = bayOuter - 0.035;
      const gSpan = span + tw;
      box(gSpan, 0.06, fw, frameMat, midX, bay.sill + 0.03, gz);
      box(gSpan, 0.06, fw, frameMat, midX, bay.top - 0.03, gz);
      addBayPanes({ axis: 'x', plane: gz, a0: x0 + 0.035, a1: x1 - 0.035, y0: bay.sill, y1: bay.top });

      const pz0 = outerZ - 0.05;
      const pz1 = bayOuter - 0.007;
      const key = `south|${xo0.toFixed(3)}|${xo1.toFixed(3)}`;
      if (!pierDone.has(key)) {
        pierDone.add(key);
        for (const [xa, xb] of [[xo0, xo0 + tw], [xo1 - tw, xo1]]) {
          const fin = box(xb - xa, WALL_H, pz1 - pz0, wallMat, (xa + xb) / 2, WALL_H / 2, (pz0 + pz1) / 2);
          scaleWallUVs(fin.geometry, xb - xa, WALL_H, pz1 - pz0);
        }
        for (const [xa, xb] of [[xo0 + tw, x0 - tw / 2], [x1 + tw / 2, xo1 - tw]]) {
          const panel = box(xb - xa, WALL_H, tw, wallMat, (xa + xb) / 2, WALL_H / 2, pz1 - tw / 2);
          scaleWallUVs(panel.geometry, xb - xa, WALL_H, tw);
        }
      }
      // 玻璃上端到凸盒顶的正面封板
      box(gSpan, WALL_H - bay.top, tw, wallMat, midX, (bay.top + WALL_H) / 2, pz1 - tw / 2);
      // 洞口两侧封墙：从地面到天花补齐，避免两侧留出空洞
      const sideDepth = pz1 - pz0;
      for (const xc of [x0 - tw / 2 + 0.002, x1 + tw / 2 - 0.002]) {
        const side = box(tw, WALL_H, sideDepth, wallMat,
          xc, WALL_H / 2, (pz0 + pz1) / 2);
        scaleWallUVs(side.geometry, tw, WALL_H, sideDepth);
      }
      // 窗顶以上填实，顶部同样不留空腔
      const fillDepth = (pz1 - tw) - pz0;
      const fillTop = WALL_H - 0.08;
      const fill = box(mouth, fillTop - bay.top, fillDepth, wallMat,
        mouthMid, (bay.top + fillTop) / 2, (pz0 + pz1 - tw) / 2);
      scaleWallUVs(fill.geometry, mouth, fillTop - bay.top, fillDepth);
    }
  }

  // ---------- 阳台半封闭围护 ----------

  // eastWallT / eastWallX 在吊顶覆盖阶段已定义（屋顶要盖到阳台东墙外表面）
  const balconySolid = new THREE.Group();
  const balconyGlass = new THREE.Group();
  balconySolid.name = 'balcony-solid';
  balconyGlass.name = 'balcony-glass';
  root.add(balconySolid, balconyGlass);
  const applyBalconyMode = addBalconyEnclosure(eastWallX, eastWallT);

  const balcony = { setMode: applyBalconyMode };

  // 半封闭阳台：两侧实墙，正面可选 1.3m 实墙 + 上方玻璃，或整面落地玻璃
  function addBalconyEnclosure(eastX, eastT) {
    const x0 = mx(1318);
    const x1 = eastX - eastT / 2;
    // 户型图：围护窗 1382–2005，两侧留实墙边（不通边）
    const wx0 = mx(1382);
    const wx1 = mx(2005);
    const z0 = mz(2157);
    const zEnd = mz(2470);
    const southT = 0.12;
    const southZ = zEnd - southT / 2;
    const parapetH = 1.3;
    const top = WALL_H - 0.04;

    // 东侧实墙
    const east = box(eastT, WALL_H, zEnd - z0, wallMat, eastX, WALL_H / 2, (z0 + zEnd) / 2);
    scaleWallUVs(east.geometry, eastT, WALL_H, zEnd - z0);
    addCollider(eastX - eastT / 2, eastX + eastT / 2, z0, zEnd);

    // 南面两侧实墙边
    for (const [a, b] of [[x0, wx0], [wx1, x1]]) {
      const margin = box(b - a, WALL_H, southT, wallMat, (a + b) / 2, WALL_H / 2, southZ);
      scaleWallUVs(margin.geometry, b - a, WALL_H, southT);
    }

    const southSpan = wx1 - wx0;
    const southMid = (wx0 + wx1) / 2;

    // 南侧正面矮墙
    const south = box(southSpan, parapetH, southT, wallMat, southMid, parapetH / 2, southZ, { parent: balconySolid });
    scaleWallUVs(south.geometry, southSpan, parapetH, southT);
    addCollider(x0, x1, southZ - southT / 2, southZ + southT / 2);

    addFrontGlazing(balconySolid, wx0, wx1, southZ, parapetH, top, true);
    addFrontGlazing(balconyGlass, wx0, wx1, southZ, 0.08, top, false);

    // 阳台正面整幅玻璃的入室天光由半球光/太阳阴影承担，不再加面光
    return (mode) => {
      const solid = mode !== 'glass';
      balconySolid.visible = solid;
      balconyGlass.visible = !solid;
      invalidateShadows();
    };

    function addFrontGlazing(parent, gx0, gx1, z, base, glassTop, transom) {
      const span = gx1 - gx0;
      const mid = (gx0 + gx1) / 2;
      const yMid = (base + glassTop) / 2;
      const glassH = glassTop - base - 0.12;
      const mullionH = glassTop - base;

      box(span, 0.06, 0.07, frameMat, mid, glassTop, z, { parent });
      box(span, 0.05, 0.07, frameMat, mid, base, z, { parent });
      if (transom) box(span, 0.045, 0.06, frameMat, mid, 2.2, z, { parent });
      const n = Math.max(2, Math.round(span / 1.05));
      for (let i = 0; i <= n; i++) {
        box(0.06, mullionH, 0.06, frameMat, gx0 + (span * i) / n, yMid, z, { parent });
      }
      box(span - 0.12, glassH, 0.014, glassMat, mid, yMid, z, { parent, cast: false, receive: false });
    }
  }

  // ---------- 灯光 ----------

  const ambient = new THREE.AmbientLight(0xfff3e4, 0.05);
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(0xdfeaf5, 0x8a7a66, 0.18);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d6, 1.7);
  sun.position.set(-8, 15, 18);
  sun.target.position.set(5.2, 0.4, 5.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // 户型实际约 10m × 11m；收紧阴影视锥可提高门扇/门底的投影分辨率，
  // 避免宽达 32m 的阴影贴图把低角度日光漏过门边。
  sun.shadow.camera.left = -8;
  sun.shadow.camera.right = 8;
  sun.shadow.camera.top = 8;
  sun.shadow.camera.bottom = -8;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  // 负偏置会把吊顶与墙顶接触缝处的墙面判为受光，沿交界处露出一条锯齿白线；
  // 改为小正偏置，让该缝隙整体落入吊顶阴影内（2cm 级偏移，接触阴影仍贴合）。
  sun.shadow.bias = 0.0004;
  // Smaller normal bias keeps wall-corner shadows attached to the geometry;
  // the larger offset visibly opens a bright seam at near-facing T joints.
  sun.shadow.normalBias = 0.0001;
  // PCFSoft 使用小滤波核，避免低角度日照下门扇投影被模糊到只剩中央暗带。
  sun.shadow.radius = 1;
  scene.add(sun);
  scene.add(sun.target);
  // 窗洞不再补 RectAreaLight 面光：它不参与阴影计算，卧室窗户的高光会穿过
  // 窗户只接受直射日光和环境光。无阴影的近窗点光会穿过墙体，
  // 在玄关、门洞和房间拐角产生不符合遮挡关系的亮斑。
  const windowLights = [];

  const ceilingLights = [];

  for (const l of CEILING_LIGHTS) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 28), lampMat);
    disc.position.set(l.x, WALL_H - 0.002, l.z);
    root.add(disc);

    // 灯圈用与门套同色的浅色收边，深色金属圈在亮吊顶上会变成黑圈
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.009, 8, 32), doorFrameMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(l.x, WALL_H - 0.01, l.z);
    root.add(ring);

    // 筒灯用朝下的 SpotLight：PointLight 贴着吊顶会把顶面打出一圈死白，
    // 换成有方向的锥形光后，天花保持干净，墙面/地面出现真实的灯下光斑。
    // 半角 0.7rad（全角 80°）对应落地光斑半径约 2.4m；此前 1.15rad 的锥
    // 半径超过 6m，筒灯会把整间屋子甚至隔壁房间都泛白（筒灯不投影时尤其明显）
    // 左下次卧门外紧邻走廊；把该灯的有效距离收在门洞之前，避免无阴影光源穿门漏光。
    const range = l.room === 'bedLower' ? 3.2 : 9.5;
    const light = new THREE.SpotLight(0xffe9cc, l.power * 0.26, range, 0.7, 0.9, 2);
    light.position.set(l.x, WALL_H - 0.06, l.z);
    light.target.position.set(l.x, 0, l.z);
    light.userData.basePower = l.power * 0.26;
    scene.add(light);
    scene.add(light.target);
    ceilingLights.push(light);

    // 灯罩朝吊顶的反弹光用吊顶自发光近似，不再额外加 PointLight：
    // 每盏筒灯多一个点光源，全屋 11 盏会让手机端的逐像素光照直接翻倍

    // 点击灯罩开/关：熄灭筒灯并换回不自发的材质
    const lampRecord = {
      kind: 'light',
      enabled: true,
      on: true,
      room: l.room,
      roots: [disc, ring],
      // 幂等设置，供设置面板的总控/分房间开关复用
      setOn(on) {
        if (lampRecord.on === on) return;
        lampRecord.on = on;
        disc.material = on ? lampMat : lampOffMat;
        light.userData.off = !on;
        lampRecord.refresh?.();
      },
      toggle() {
        lampRecord.setOn(!lampRecord.on);
      },
      update() {},
    };
    disc.userData.interact = lampRecord;
    ring.userData.interact = lampRecord;
    interactions.push(lampRecord);
  }

  // ---------- 室外 ----------

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(90, 40, 20),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  scene.add(sky);

  // 草地：细密的色斑与草叶，避免窗外是一整块纯绿色平面
  const groundTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#75836a';
    g.fillRect(0, 0, 256, 256);
    let seed = 4177;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 420; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      const r = 3 + rnd() * 22;
      const shades = ['#6b7a60', '#7f8d70', '#8b977c', '#64725a', '#8f9278'];
      g.fillStyle = shades[Math.floor(rnd() * shades.length)];
      g.globalAlpha = 0.12 + rnd() * 0.2;
      g.beginPath();
      g.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      g.strokeStyle = rnd() > 0.5 ? 'rgba(96,110,84,0.5)' : 'rgba(146,153,126,0.45)';
      g.lineWidth = 0.6 + rnd() * 0.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 1.6, y - 1.5 - rnd() * 2.5);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(60, 60);
    tex.anisotropy = 8;
    return tex;
  })();

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.09;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---------- 室外景观 ----------

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4634, roughness: 1 });
  const leafMats = [0x3f6b38, 0x4b7a40, 0x578a49, 0x629254].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.94 }),
  );
  // 树冠用同一团不规则几何体：按顶点位置做确定性扰动，
  // 共享顶点位移一致不会裂开，轮廓也不再是完美的球
  function leafBlobGeometry(radius) {
    const geo = new THREE.IcosahedronGeometry(radius, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
      const f = 0.86 + (n - Math.floor(n)) * 0.28;
      pos.setXYZ(i, x * f, y * f, z * f);
    }
    geo.computeVertexNormals();
    return geo;
  }
  const treeSpots = [
    [-6.5, 1.5, 1.2], [-8.0, 5.0, 1.35], [-6.8, 9.0, 1.1], [-7.5, 12.5, 1.25],
    [-4.0, 16.0, 1.0], [2.0, 17.0, 1.2], [6.0, 18.5, 1.3], [10.5, 17.5, 1.0],
    [15.5, 12.0, 1.25], [16.0, 7.5, 1.15], [15.0, 3.0, 1.0], [-1.0, -7.0, 1.1],
    [4.0, -8.0, 0.95], [9.0, -7.5, 1.2], [16.0, -3.0, 1.05],
    [-13.0, 23.0, 1.5], [1.5, 27.0, 1.7], [12.0, 26.0, 1.6], [21.0, 18.0, 1.45],
    [-18.0, 15.0, 1.4], [-20.0, 3.0, 1.5], [19.0, -2.0, 1.4], [7.0, -14.0, 1.45],
  ];

  for (const [x, z, s] of treeSpots) {
    const tg = new THREE.Group();
    tg.position.set(x, -0.09, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * s, 0.16 * s, 2.5 * s, 8), trunkMat);
    trunk.position.y = 1.25 * s;
    trunk.castShadow = true;
    tg.add(trunk);
    // 一团 TreeGroup：外围小团打散轮廓，中心保留大团压住树干
    const blobs = [
      [0, 2.75, 0, 0.88],
      [0.55, 2.5, 0.22, 0.58],
      [-0.52, 2.45, -0.22, 0.6],
      [0.08, 3.25, -0.08, 0.66],
      [0.32, 2.0, 0.4, 0.47],
      [-0.34, 2.05, -0.42, 0.5],
      [0.62, 2.95, -0.18, 0.43],
      [-0.58, 3.0, 0.22, 0.45],
      [0.05, 1.85, 0.08, 0.42],
    ];
    blobs.forEach(([bx, by, bz, br], i) => {
      const leaf = new THREE.Mesh(leafBlobGeometry(br * s), leafMats[i % leafMats.length]);
      leaf.position.set(bx * s, by * s, bz * s);
      leaf.castShadow = true;
      tg.add(leaf);
    });
    // 树脚灌木，挡住树干与地面的生硬交线
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + x;
      const bush = new THREE.Mesh(
        new THREE.SphereGeometry((0.3 + (i % 2) * 0.1) * s, 8, 6),
        leafMats[(i + 1) % leafMats.length],
      );
      bush.position.set(Math.cos(a) * 0.45 * s, 0.28 * s, Math.sin(a) * 0.4 * s);
      bush.castShadow = true;
      tg.add(bush);
    }
    scene.add(tg);
  }

  const facadeTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#9aa3a5';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(64,80,92,0.4)';
    for (let r = 0; r < 8; r++) {
      for (let col = 0; col < 6; col++) g.fillRect(6 + col * 20, 8 + r * 15, 11, 8);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  })();

  const buildingSpots = [
    [-62, 46, 30, 20, 18], [-40, 70, 36, 24, 24], [4, 74, 44, 24, 20],
    [52, 60, 32, 22, 22], [64, 12, 28, 20, 16], [-14, -62, 32, 22, 20],
  ];
  for (const [x, z, w, d, h] of buildingSpots) {
    const tex = facadeTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(Math.max(2, Math.round(w / 7)), Math.max(2, Math.round(h / 6)));
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ map: tex, color: 0xb9c2c4, roughness: 0.9 }),
    );
    b.position.set(x, h / 2 - 0.09, z);
    b.castShadow = false;
    b.receiveShadow = false;
    scene.add(b);
  }

  return {
    root, colliders, floorMeshes, wallMeshes, interactions, balcony, balconyDoor, nicheWall, updateInteractions,
    glossyMaterials,
    lights: { ambient, hemi, sun, sky, ceilingLights, windowLights, lampMat, ceilMat },
    vent: {
      set(on) {
        ventGroup.visible = on;
        if (ventInfill) ventInfill.visible = !on;
        invalidateShadows();
      },
    },
  };
}
