import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { WALL_H, WALLS, FLOORS, BAYS, SHAFTS, CEILING_LIGHTS, PX_PER_M, BAY_TW, mx, mz } from './plan.js';
import { createFloorMaterial, createWallMaterial, WALL_TEX_METERS, skyTexture } from './textures.js';

RectAreaLightUniformsLib.init();

const LIGHT_BOOST = 0.16;
const ROOM_PROBE = 0.45; // 墙面取样点距墙中心线的距离（米）

// 窗洞天光：冷色面光贴窗朝内，只补充窗口附近的漫射光；方向性亮斑仍由太阳阴影负责
const DAYLIGHT_COLOR = 0xe4edf9;
const DAYLIGHT_POWER = 3.0;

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
  const daylightLights = [];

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
    const snap = (end) => {
      for (const p of WALLS) {
        if (p.o === w.o) continue;
        if (w.at < p.from - 1 || w.at > p.to + 1) continue;
        if (Math.abs(end - p.at) > p.t / 2 + 1) continue;
        const mutual = Math.abs(p.from - w.at) <= w.t / 2 + 1 || Math.abs(p.to - w.at) <= w.t / 2 + 1;
        if (!mutual || end < p.at) return p.at;
        const far = p.at + p.t / 2;
        return Math.abs(end - far) <= 0.75 ? far - 1 : end;
      }
      return end;
    };
    return { ...w, from: snap(w.from), to: snap(w.to) };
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

  const wallMat = createWallMaterial();
  // 暖白哑光顶面，靠轻微自发光补足室内漫反射
  const ceilMat = new THREE.MeshStandardMaterial({
    color: 0xefe9df, roughness: 0.97, emissive: 0xeee6d9, emissiveIntensity: 0.14,
  });
  // 哑光枪灰窗框
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x353836, roughness: 0.5, metalness: 0.7 });
  // 奶油色肤感门套与门板
  const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: 0.7 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0xefe9df, roughness: 0.64 });
  const entryDoorMat = new THREE.MeshStandardMaterial({ color: 0x4a382c, roughness: 0.55 });
  const doorPanelMat = new THREE.MeshStandardMaterial({ color: 0xe3dcd0, roughness: 0.68 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe8e8, transparent: true, opacity: 0.12, roughness: 0.03, metalness: 0,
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
    color: 0x2a2622, emissive: 0xffdfae, emissiveIntensity: 2.2, roughness: 0.5,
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
  // 吊顶要铺满室内：房间矩形每条边延伸到相邻墙体的中心线，
  // 相邻房间的吊顶便在墙顶中心线上严丝合缝对接，墙顶与吊顶之间不再有朝天缝。
  const wallBands = wallsGeo.map((w) => {
    const half = w.t / PX_PER_M / 2;
    return w.o === 'v'
      ? { o: 'v', c: mx(w.at), half, s: mz(w.from), e: mz(w.to) }
      : { o: 'h', c: mz(w.at), half, s: mx(w.from), e: mx(w.to) };
  });

  function extendEdge(edge, dir, s1, s2, o) {
    let out = edge;
    for (const b of wallBands) {
      if (b.o !== o) continue;
      if (s2 <= b.s + 1e-4 || s1 >= b.e - 1e-4) continue;
      if ((b.c - edge) * dir <= 1e-4) continue; // 墙中心线须在矩形外侧
      if (Math.abs(edge - (b.c - dir * b.half)) > 0.06) continue; // 本侧墙面须贴边
      if (Math.abs(b.c - edge) > Math.abs(out - edge)) out = b.c;
    }
    return out;
  }

  // 门槛 / 过门石矩形整块位于墙体覆盖带内，其吊顶由两侧房间延伸覆盖，
  // 否则会与房间吊顶重叠、底面共面闪烁
  const insideWallBand = (x1, x2, z1, z2) =>
    wallBands.some((b) =>
      b.o === 'v'
        ? Math.abs((x1 + x2) / 2 - b.c) < b.half && z2 > b.s && z1 < b.e
        : Math.abs((z1 + z2) / 2 - b.c) < b.half && x2 > b.s && x1 < b.e);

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

    // 门槛位置的吊顶由两侧房间延伸覆盖，这里跳过
    if (insideWallBand(x1, x2, z1, z2)) continue;

    // 顶棚参与阴影，挡住直射阳光，室内只留窗洞光斑与灯光。
    // 底面与墙顶(WALL_H)严格齐平：若与墙顶重叠 1cm，吊顶侧面会与过梁/墙面共面，
    // 在墙顶交界处产生锯齿状 z-fighting 亮带
    const cx1 = extendEdge(x1, -1, z1, z2, 'v');
    const cx2 = extendEdge(x2, 1, z1, z2, 'v');
    const cz1 = extendEdge(z1, -1, x1, x2, 'h');
    const cz2 = extendEdge(z2, 1, x1, x2, 'h');
    box(cx2 - cx1, 0.1, cz2 - cz1, ceilMat, (cx1 + cx2) / 2, WALL_H + 0.05, (cz1 + cz2) / 2);
  }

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
          box(0.014, 0.09, e0 - s0, doorFrameMat, c - off, 0.045, m0, { cast: false });
          box(0.014, 0.09, e1 - s1, doorFrameMat, c + off, 0.045, m1, { cast: false });
        } else {
          box(e0 - s0, 0.09, 0.014, doorFrameMat, m0, 0.045, c - off, { cast: false });
          box(e1 - s1, 0.09, 0.014, doorFrameMat, m1, 0.045, c + off, { cast: false });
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
    },
  };

  // 阳台推拉门：可整体拆除留门洞，拆除后隐藏几何并放开碰撞与交互
  const balconyDoor = {
    setPresent(present) {
      for (const s of sliders) s.setPresent(present);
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

    const leafW = span - 0.06;
    const leafMat = op.style === 'entry' ? entryDoorMat : doorMat;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, top - 0.08, 0.045), leafMat);
    leaf.position.set(0.03 + leafW / 2, (top - 0.08) / 2 + 0.02, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    group.add(leaf);

    if (op.style === 'entry') {
      const upper = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.64, (top - 0.08) * 0.34, 0.012), new THREE.MeshStandardMaterial({ color: 0x3a2b21, roughness: 0.56 }));
      upper.position.set(0.03 + leafW / 2, (top - 0.08) * 0.68, 0.029);
      group.add(upper);
      const lower = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.64, (top - 0.08) * 0.36, 0.012), new THREE.MeshStandardMaterial({ color: 0x3a2b21, roughness: 0.56 }));
      lower.position.set(0.03 + leafW / 2, (top - 0.08) * 0.29, 0.029);
      group.add(lower);
    } else {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.6, (top - 0.08) * 0.56, 0.012), doorPanelMat);
      panel.position.set(0.03 + leafW / 2, (top - 0.08) * 0.52, 0.029);
      group.add(panel);
    }

    // 把手（两侧）
    const metalDark = new THREE.MeshStandardMaterial({ color: 0x8f8c86, roughness: 0.42, metalness: 0.85 });
    for (const side of [1, -1]) {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 12), metalDark);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(0.03 + leafW - 0.1, 1.02, side * 0.055);
      group.add(handle);
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 16), metalDark);
      rose.rotation.x = Math.PI / 2;
      rose.position.set(0.03 + leafW - 0.1, 1.02, side * 0.026);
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
      },
    };
    for (const panel of panels) panel.userData.interact = record;
    interactions.push(record);

    sliders.push({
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

      // 台面 / 顶板（顶板盖住整个口，含机位；顶部与房屋顶齐平）
      box(depth + 0.15, 0.08, span, doorFrameMat, (outerX + bayOuter) / 2 + 0.05, bay.sill - 0.04, midZ);
      box(depth + 0.15, 0.08, mouth, ceilMat, (outerX + bayOuter) / 2 + 0.05, WALL_H - 0.04, mouthMid);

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
      box(mouth, 0.08, depth + 0.15, ceilMat, mouthMid, WALL_H - 0.04, (outerZ + bayOuter) / 2 + 0.05);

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

  // 阳台东墙与客厅东外墙（v@2034）同线同厚，向南直接延续
  const eastWallT = 37 / PX_PER_M;
  const eastWallX = mx(2034);
  const balconySolid = new THREE.Group();
  const balconyGlass = new THREE.Group();
  balconySolid.name = 'balcony-solid';
  balconyGlass.name = 'balcony-glass';
  root.add(balconySolid, balconyGlass);
  addBalconyEnclosure(eastWallX, eastWallT);

  const balcony = {
    setMode(mode) {
      const solid = mode !== 'glass';
      balconySolid.visible = solid;
      balconyGlass.visible = !solid;
    },
  };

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

    // 阳台正面整幅玻璃的入室天光
    addDaylightLight(
      (wx0 + wx1) / 2, 2.2, southZ - 0.09,
      (wx0 + wx1) / 2, southZ - 1.2,
      wx1 - wx0, 1.2,
    );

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
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 16;
  sun.shadow.camera.bottom = -16;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  // VSM 半影由 radius（texel）控制；配合 blurSamples 平滑吊顶阴影边界
  sun.shadow.radius = 4;
  sun.shadow.blurSamples = 10;
  scene.add(sun);
  scene.add(sun.target);

  // ---------- 窗洞天光 ----------

  function addDaylightLight(x, y, z, lookX, lookZ, width, height) {
    const light = new THREE.RectAreaLight(DAYLIGHT_COLOR, DAYLIGHT_POWER, width, height);
    light.position.set(x, y, z);
    light.lookAt(lookX, y, lookZ);
    light.userData.basePower = DAYLIGHT_POWER;
    scene.add(light);
    daylightLights.push(light);
  }

  for (const w of wallsGeo) {
    const c = w.o === 'v' ? mx(w.at) : mz(w.at);
    for (const op of w.openings) {
      if (!op.light) continue;
      const a0 = w.o === 'v' ? mz(op.from) : mx(op.from);
      const a1 = w.o === 'v' ? mz(op.to) : mx(op.to);
      const mid = (a0 + a1) / 2;
      const yMid = (op.sill + op.top) / 2;
      // 离墙 9cm 放进室内，避免面光与窗框重叠
      if (w.o === 'v') {
        addDaylightLight(c + op.light * 0.09, yMid, mid, c + op.light * 1.2, mid, a1 - a0, op.top - op.sill);
      } else {
        addDaylightLight(mid, yMid, c + op.light * 0.09, mid, c + op.light * 1.2, a1 - a0, op.top - op.sill);
      }
    }
  }

  const ceilingLights = [];

  for (const l of CEILING_LIGHTS) {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 28), lampMat);
    disc.position.set(l.x, WALL_H - 0.002, l.z);
    root.add(disc);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.012, 8, 32), metalMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(l.x, WALL_H - 0.01, l.z);
    root.add(ring);

    const light = new THREE.PointLight(0xffe9cc, l.power * LIGHT_BOOST, 8.5, 2);
    light.position.set(l.x, WALL_H - 0.28, l.z);
    light.userData.basePower = l.power * LIGHT_BOOST;
    scene.add(light);
    ceilingLights.push(light);
  }

  // ---------- 室外 ----------

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(90, 40, 20),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  scene.add(sky);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({ color: 0x6f7d65, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.09;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---------- 室外景观 ----------

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4634, roughness: 1 });
  const leafMats = [0x4f7a45, 0x5f8a4e, 0x6d9458].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }),
  );
  const treeSpots = [
    [-6.5, 1.5, 1.2], [-8.0, 5.0, 1.35], [-6.8, 9.0, 1.1], [-7.5, 12.5, 1.25],
    [-4.0, 16.0, 1.0], [2.0, 17.0, 1.2], [6.0, 18.5, 1.3], [10.5, 17.5, 1.0],
    [15.5, 12.0, 1.25], [16.0, 7.5, 1.15], [15.0, 3.0, 1.0], [-1.0, -7.0, 1.1],
    [4.0, -8.0, 0.95], [9.0, -7.5, 1.2], [16.0, -3.0, 1.05],
  ];

  for (const [x, z, s] of treeSpots) {
    const tg = new THREE.Group();
    tg.position.set(x, -0.09, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * s, 0.15 * s, 2.4 * s, 8), trunkMat);
    trunk.position.y = 1.2 * s;
    trunk.castShadow = true;
    tg.add(trunk);
    const blobs = [
      [0, 2.9, 0, 0.85],
      [0.52, 2.5, 0.2, 0.56],
      [-0.48, 2.55, -0.2, 0.54],
      [0.08, 3.45, -0.1, 0.52],
    ];
    blobs.forEach(([bx, by, bz, br], i) => {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(br * s, 12, 9), leafMats[i % leafMats.length]);
      leaf.position.set(bx * s, by * s, bz * s);
      leaf.castShadow = true;
      tg.add(leaf);
    });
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
    glossyMaterials, daylightLights,
    lights: { ambient, hemi, sun, sky, ceilingLights, lampMat, ceilMat },
    vent: {
      set(on) {
        ventGroup.visible = on;
        if (ventInfill) ventInfill.visible = !on;
      },
    },
  };
}
