import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { pbrTextures } from '../pbr.js';

// 家具统一约定：原点在地面中心，正面朝 +Z

const std = (color, roughness = 0.8, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const phys = (params) => new THREE.MeshPhysicalMaterial(params);

const woodMat = (color, roughness) => phys({
  color, roughness, metalness: 0,
  clearcoat: 0.07, clearcoatRoughness: 0.65, envMapIntensity: 0.5,
});

const metalMat = (color, roughness, env = 1.2) => {
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 1 });
  mat.envMapIntensity = env;
  return mat;
};

const fabric = (color, roughness = 0.96) => phys({
  color, roughness, metalness: 0,
  // 哑光梭织布：高光收窄，避免软包出现塑料感的整片反光
  sheen: 0.28, sheenRoughness: 0.72,
  sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.16),
  envMapIntensity: 0.26,
});

const fabricDouble = (color, roughness = 0.94) => {
  const mat = fabric(color, roughness);
  mat.side = THREE.DoubleSide;
  return mat;
};

// 熄屏电视玻璃：真实面板几乎全黑，只留极淡的窗光反射与灰层；
// 反射本身交给 HDRI，贴图只压住底色，避免整块屏幕发灰像没关机的蓝屏
function screenOffMaterial() {
  const mat = phys({
    color: 0xffffff, roughness: 0.05, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.35,
  });
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  if (typeof document === 'undefined' || isJsdom) {
    mat.color.setHex(0x080a0d);
    return mat;
  }
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 576;
  const g = c.getContext?.('2d');
  if (!g) {
    mat.color.setHex(0x080a0d);
    return mat;
  }
  g.fillStyle = '#06080b';
  g.fillRect(0, 0, 1024, 576);
  // 左上角斜向窗光，控制在小范围内，避免整块屏幕被灰雾盖住
  const win = g.createRadialGradient(250, 150, 12, 250, 150, 300);
  win.addColorStop(0, 'rgba(196,212,228,0.16)');
  win.addColorStop(0.45, 'rgba(150,170,190,0.06)');
  win.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = win;
  g.fillRect(0, 0, 1024, 576);
  // 一道更淡的斜向光带，模拟天花板灯槽
  const band = g.createLinearGradient(0, 420, 1024, 120);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, 'rgba(210,220,232,0.055)');
  band.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = band;
  g.fillRect(0, 0, 1024, 576);
  // 少量灰尘颗粒与四角压暗
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(220,228,236,${0.005 + Math.random() * 0.008})`;
    g.beginPath();
    g.arc(Math.random() * 1024, Math.random() * 576, Math.random() * 1.4 + 0.4, 0, Math.PI * 2);
    g.fill();
  }
  const vig = g.createRadialGradient(512, 288, 240, 512, 288, 640);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = vig;
  g.fillRect(0, 0, 1024, 576);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  mat.map = tex;
  return mat;
}

// 暖现代/奶油风：浅橡木、亚麻织物、哑光石英与拉丝五金
export const MAT = {
  walnut: woodMat(0x5b4433, 0.58),
  oak: woodMat(0xb69570, 0.62),
  paleWood: woodMat(0xd2bb9e, 0.64),
  fabricGray: fabric(0x9c978e),
  fabricBeige: fabric(0xc1b2a0),
  fabricDark: fabric(0x5c5952),
  // 视频同款橄榄绿沙发：深色底框 + 中色坐垫 + 浅一档靠垫
  fabricOliveDeep: fabric(0x565c40),
  fabricOlive: fabric(0x666b4b),
  fabricOliveLight: fabric(0x737858),
  basket: fabricDouble(0xc1b2a0),
  basketLight: fabricDouble(0xd6ccbc),
  cream: phys({ color: 0xece6db, roughness: 0.7, metalness: 0, clearcoat: 0.04, clearcoatRoughness: 0.6, envMapIntensity: 0.45 }),
  white: phys({ color: 0xf1efe8, roughness: 0.55, metalness: 0, clearcoat: 0.1, clearcoatRoughness: 0.45, envMapIntensity: 0.6 }),
  ceramic: phys({ color: 0xf4f3ef, roughness: 0.22, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }),
  black: std(0x232422, 0.6),
  metal: metalMat(0x8d9192, 0.34),
  brass: metalMat(0xa98a5e, 0.4),
  leaf: std(0x3f7a45, 0.75),
  leafLight: std(0x5d9558, 0.75),
  driedStem: std(0x9a7f5f, 0.95),
  pampas: std(0xd8caac, 1),
  pot: std(0xa9a49c, 0.75),
  soil: std(0x3a2c21, 1),
  rug: fabric(0xc6b7a2, 1),
  rugBorder: fabric(0x9b8973, 1),
  duvet: fabric(0xded3c2, 0.95),
  duvetAccent: fabric(0xa6ae9f, 0.95),
  pillow: fabric(0xf2eee5, 0.95),
  sheet: fabric(0xf3efe6, 0.97),
  mattress: fabric(0xf4f1ea, 0.98),
  throw: fabric(0x9b6f57, 0.97),
  cushionRust: fabric(0x9b6f57, 0.95),
  cushionSage: fabric(0x8e9783, 0.95),
  appliance: phys({ color: 0xeeece6, roughness: 0.3, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.16, envMapIntensity: 0.85 }),
  steel: metalMat(0xc3c7c6, 0.24, 1.1),
  steelBrushed: metalMat(0xb8bcba, 0.4, 0.55),
  blackGlass: phys({ color: 0x0b0d0e, roughness: 0.06, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3 }),
  cup: phys({ color: 0xe9f2f0, transparent: true, opacity: 0.26, roughness: 0.06, metalness: 0, ior: 1.45, envMapIntensity: 1.5, side: THREE.DoubleSide }),
  shadow: std(0x24211e, 0.9),
  recess: std(0xbfb5a6, 0.86),
  slatGap: std(0x3a2e23, 0.95),
  lampWarm: new THREE.MeshStandardMaterial({ color: 0xfff1d8, emissive: 0xffd2a0, emissiveIntensity: 1.1, roughness: 0.5 }),
  shade: new THREE.MeshStandardMaterial({
    color: 0xf5ecdc, emissive: 0xffcf96, emissiveIntensity: 1.15, roughness: 0.92, side: THREE.DoubleSide,
  }),
  screen: screenOffMaterial(),
  bezel: phys({ color: 0x0e1013, roughness: 0.35, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.2 }),
  tvBody: std(0x141619, 0.52),
  tvFrame: metalMat(0x34383c, 0.3, 1.0),
  tvStand: metalMat(0x2b2e31, 0.34, 0.9),
  standbyLed: new THREE.MeshStandardMaterial({
    color: 0x1a1a1a, emissive: 0xfff2df, emissiveIntensity: 1.2, roughness: 0.4,
  }),
  glass: phys({
    color: 0xdfeaeb, transparent: true, opacity: 0.12, roughness: 0.03,
    metalness: 0, ior: 1.5, envMapIntensity: 1.5,
    side: THREE.DoubleSide, depthWrite: false,
  }),
  stoneTop: phys({ color: 0xe6e2d8, roughness: 0.34, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.5, envMapIntensity: 0.7 }),
};

const BOOK_COLORS = [0x7a4a3a, 0x3e5a6b, 0x7b6b45, 0x8c8c8c, 0x4f6350, 0x9c7f5f];
export const BOOK_MATS = BOOK_COLORS.map((c) => std(c, 0.9));

const UPHOLSTERY_MATS = ['fabricGray', 'fabricBeige', 'fabricDark', 'fabricOliveDeep', 'fabricOlive', 'fabricOliveLight'];
const BEDDING_MATS = ['duvet', 'duvetAccent', 'pillow', 'sheet', 'mattress'];
const ACCENT_MATS = ['throw', 'cushionRust', 'cushionSage'];
const RUG_MATS = ['rug', 'rugBorder'];

// 载入真实贴图后给共享材质补上贴图；颜色仍由 MAT 里的色值控制
// texTile = 一张贴图覆盖的真实边长（米），part() 会按几何尺寸重算 UV
export function applyFurnitureTextures() {
  const oak = pbrTextures('oak', 1);
  if (!oak) return;
  const walnut = pbrTextures('walnut', 1);
  const linen = pbrTextures('linen', 1);
  const weave = pbrTextures('weave', 1);
  const boucle = pbrTextures('boucle', 1);
  const marble = pbrTextures('marble', 1);
  const plaster = pbrTextures('plaster', 1);
  const steel = pbrTextures('steel', 1);

  const assign = (mat, tex, normalScale, texTile, roughness = 1) => {
    mat.map = tex.map;
    mat.normalMap = tex.normalMap;
    mat.roughnessMap = tex.roughnessMap;
    mat.normalScale.set(normalScale, normalScale);
    mat.roughness = roughness;
    mat.userData.texTile = texTile;
    mat.needsUpdate = true;
  };

  assign(MAT.oak, oak, 0.9, 0.45);
  assign(MAT.paleWood, oak, 0.9, 0.45);
  assign(MAT.walnut, walnut, 1.0, 0.6);
  // 沙发/单椅主体用中粗梭织布，靠垫用粗花呢，床品保留细亚麻
  for (const key of UPHOLSTERY_MATS) assign(MAT[key], weave, 1.7, 0.22);
  for (const key of BEDDING_MATS) assign(MAT[key], linen, 2.6, 0.24);
  for (const key of ACCENT_MATS) assign(MAT[key], boucle, 1.8, 0.16);
  for (const key of ['basket', 'basketLight']) assign(MAT[key], weave, 1.2, 0.12);
  for (const key of RUG_MATS) assign(MAT[key], weave, 1.3, 0.36);
  // 奶白柜门/台面补一层极浅的橘皮纹理，避免大面积纯色塑料感
  assign(MAT.cream, plaster, 0.22, 0.6, 0.95);
  assign(MAT.white, plaster, 0.18, 0.6, 0.9);
  assign(MAT.stoneTop, marble, 0.35, 0.9, 0.8);
  // 金属件补真实扫描的微表面：拉丝/喷砂的粗糙度起伏能打散大面积镜面反射，
  // 避免油烟机、冰箱把手看起来像抛光塑料
  assign(MAT.steel, steel, 0.35, 0.3, 0.7);
  assign(MAT.steelBrushed, steel, 0.55, 0.24, 0.85);
  assign(MAT.metal, steel, 0.3, 0.2, 0.7);
  assign(MAT.appliance, plaster, 0.16, 0.7, 0.7);
}

const GLOSSY_MATS = ['metal', 'brass', 'steel', 'steelBrushed', 'glass', 'cup', 'blackGlass', 'stoneTop', 'screen', 'bezel', 'tvFrame', 'tvStand']; // appliance 走 scene.environment

// 高反射材质单独挂 HDRI，保留玻璃/金属反射；传 null 时清除
export function applyGlossyEnv(envTexture) {
  for (const key of GLOSSY_MATS) {
    const mat = MAT[key];
    mat.envMap = envTexture;
    mat.needsUpdate = true;
  }
}

// ---------- 贴图真实密度 ----------

// 家具贴图按真实尺寸铺贴：5cm 拉手与 2m 柜门上的木纹/布纹密度一致，
// 避免整张纹理被拉伸到柜门上（这是最明显的“假”感来源）
const scaledGeos = new WeakSet();

function scaleRadialUV(geo, tile, uMeters, vMeters) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) * uMeters) / tile, (uv.getY(i) * vMeters) / tile);
  }
}

function projectBoxUV(geo, tile) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const index = geo.index;
  const total = index ? index.count : pos.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let t = 0; t < total; t += 3) {
    const i0 = index ? index.getX(t) : t;
    const i1 = index ? index.getX(t + 1) : t + 1;
    const i2 = index ? index.getX(t + 2) : t + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    let getU;
    let getV;
    if (ax >= ay && ax >= az) {
      getU = (p) => p.z;
      getV = (p) => p.y;
    } else if (ay >= az) {
      getU = (p) => p.x;
      getV = (p) => p.z;
    } else {
      getU = (p) => p.x;
      getV = (p) => p.y;
    }
    uv.setXY(i0, getU(a) / tile, getV(a) / tile);
    uv.setXY(i1, getU(b) / tile, getV(b) / tile);
    uv.setXY(i2, getU(c) / tile, getV(c) / tile);
  }
}

function scaleCylinderUV(geo, tile) {
  const { radiusTop = 0, radiusBottom = 0, height = 0 } = geo.parameters ?? {};
  const r = (radiusTop + radiusBottom) / 2;
  const uv = geo.attributes.uv;
  const index = geo.index;
  const seen = new Set();
  for (const grp of geo.groups ?? []) {
    const side = grp.materialIndex === 0;
    const su = side ? (Math.PI * 2 * r) / tile : (2 * r) / tile;
    const sv = side ? height / tile : (2 * r) / tile;
    for (let i = grp.start; i < grp.start + grp.count; i++) {
      const vi = index ? index.getX(i) : i;
      if (seen.has(vi)) continue;
      seen.add(vi);
      uv.setXY(vi, uv.getX(vi) * su, uv.getY(vi) * sv);
    }
  }
}

function scaleTextureUV(geo, mat) {
  const tile = mat?.userData?.texTile;
  if (!tile || scaledGeos.has(geo)) return;
  scaledGeos.add(geo);
  switch (geo.type) {
    case 'BoxGeometry':
    case 'RoundedBoxGeometry':
      projectBoxUV(geo, tile);
      break;
    case 'CylinderGeometry':
      scaleCylinderUV(geo, tile);
      break;
    case 'LatheGeometry': {
      const pts = geo.parameters?.points ?? [];
      let rMax = 0;
      let yMin = Infinity;
      let yMax = -Infinity;
      for (const p of pts) {
        rMax = Math.max(rMax, p.x);
        yMin = Math.min(yMin, p.y);
        yMax = Math.max(yMax, p.y);
      }
      const phi = geo.parameters?.phiLength ?? Math.PI * 2;
      scaleRadialUV(geo, tile, phi * rMax, Math.max(0.01, yMax - yMin));
      break;
    }
    case 'SphereGeometry': {
      const r = geo.parameters?.radius ?? 0.5;
      scaleRadialUV(geo, tile, Math.PI * 2 * r, Math.PI * r);
      break;
    }
    case 'TubeGeometry': {
      const r = geo.parameters?.radius ?? 0.01;
      scaleRadialUV(geo, tile, Math.PI * 2 * r, geo.parameters?.path?.getLength?.() ?? 1);
      break;
    }
    case 'PlaneGeometry': {
      const { width = 1, height = 1 } = geo.parameters ?? {};
      scaleRadialUV(geo, tile, width, height);
      break;
    }
    case 'ExtrudeGeometry':
      scaleRadialUV(geo, tile, 1, 1);
      break;
    default:
      break;
  }
}

export function part(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  scaleTextureUV(geo, mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const RB = (w, h, d, r = 0.02) => new RoundedBoxGeometry(w, h, d, 3, r);
export const CYL = (rt, rb, h, seg = 20) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const LATHE = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

// 落地家具的软接触阴影：日光阴影之外的接地暗部，避免家具像“浮”在地板上
let contactShadowMat = null;

function contactShadowMaterial() {
  if (contactShadowMat) return contactShadowMat;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext?.('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(128, 128, 6, 128, 128, 126);
  grad.addColorStop(0, 'rgba(0,0,0,0.66)');
  grad.addColorStop(0.42, 'rgba(0,0,0,0.4)');
  grad.addColorStop(0.78, 'rgba(0,0,0,0.11)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  contactShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  return contactShadowMat;
}

export function contactShadow(w, d) {
  const mat = contactShadowMaterial();
  if (!mat) return null;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.24, d * 1.24), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.006;
  mesh.renderOrder = 1;
  mesh.userData.isContactShadow = true;
  return mesh;
}

// 软包盒：顶面加低频起伏，让被子/坐垫不再像硬盒
export function clothBox(w, h, d, r = 0.03, fold = 0.006, seed = 0) {
  const geo = new RoundedBoxGeometry(w, h, d, 5, r);
  const pos = geo.attributes.position;
  const top = h / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y <= top - 0.03) continue;
    const n = Math.sin(x * 7.3 + seed) * Math.cos(z * 5.1 + seed * 1.7)
      + 0.5 * Math.sin(x * 13.1 - z * 9.7 + seed * 0.6);
    pos.setY(i, y + n * fold);
  }
  geo.computeVertexNormals();
  return geo;
}

// 搭毯：先平铺一段，再翻过边缘自然下垂的薄布。
// 局部坐标：平铺段沿 -Z，翻边在 z=0，垂落段朝 +Z；宽度沿 X。
// 布面有横向下垂与低频褶皱，下摆长度沿宽度轻微起伏，避免切得笔直像硬板。
export function drapeCloth(w, flat, drop, seed = 0) {
  const bend = 0.03;
  const cols = 20;
  const rows = 28;
  const W = cols + 1;
  const arc = (Math.PI / 2) * bend;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const x = (u - 0.5) * w;
      const dropC = drop * (1 + 0.05 * Math.sin(u * 8.2 + seed));
      const s = t * (flat + arc + dropC);
      let cy;
      let cz;
      if (s <= flat) {
        cz = s - flat;
        cy = 0;
      } else if (s <= flat + arc) {
        const a = (s - flat) / bend;
        cz = bend * Math.sin(a);
        cy = -bend * (1 - Math.cos(a));
      } else {
        cz = bend;
        cy = -bend - (s - flat - arc);
      }
      // 翻过边缘后布面向中间塌陷一点，布面再叠一层低频褶皱
      const hang = Math.min(1, Math.max(0, (s - flat + 0.05) / 0.12));
      const sag = -(0.002 + 0.01 * hang) * Math.cos((u - 0.5) * Math.PI);
      const fold = 0.005 * Math.sin(x * 7.7 + seed) * Math.sin(s * 6.1 + seed * 1.3) * Math.min(1, s / 0.1);
      pos.push(x, cy + sag + fold, cz);
      uv.push(x / 0.16, s / 0.16);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * W + c;
      const b = a + W;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// 枕头几何：超椭球把球面拉成圆角矩形，四边自然收薄，中间鼓起
export function softPillowGeo(w, h, t, boxy = 0.62, puff = 0.9) {
  const geo = new THREE.SphereGeometry(0.5, 28, 20);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i) * 2;
    const ny = pos.getY(i) * 2;
    const nz = pos.getZ(i) * 2;
    const sx = Math.sign(nx) * Math.abs(nx) ** boxy;
    const sy = Math.sign(ny) * Math.abs(ny) ** boxy;
    const sz = Math.sign(nz) * Math.abs(nz) ** puff;
    // 1% 左右的低频起伏，靠高光表现布面松弛感，避免枕头像光滑气球
    const wr = 1 + 0.012 * Math.sin(nx * 6.1 + nz * 5.3) * Math.cos(ny * 4.7 - nx * 2.1);
    pos.setXYZ(i, sx * w / 2 * wr, sy * h / 2 * wr, sz * t / 2 * wr);
  }
  geo.computeVertexNormals();
  return geo;
}

// 立放靠枕：高度沿 Y、厚度沿 Z，负 rx 即向床头方向后仰
export function cushion(parent, w, h, t, mat, x, y, z, rx = -0.22, ry = 0, rz = 0, boxy = 0.62) {
  return part(parent, softPillowGeo(w, h, t, boxy), mat, x, y, z, rx, ry, rz);
}

// 上下口径不同的方锥台，用于油烟机罩
export function taperBox(wTop, dTop, wBottom, dBottom, h) {
  const hwT = wTop / 2;
  const hdT = dTop / 2;
  const hwB = wBottom / 2;
  const hdB = dBottom / 2;
  const hy = h / 2;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -hwB, -hy, -hdB, hwB, -hy, -hdB, hwB, -hy, hdB, -hwB, -hy, hdB,
    -hwT, hy, -hdT, hwT, hy, -hdT, hwT, hy, hdT, -hwT, hy, hdT,
  ], 3));
  geo.setIndex([
    0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6,
    0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0,
  ]);
  geo.computeVertexNormals();
  return geo;
}

// 圆管路径，用于龙头出水弯管
export function tube(parent, pts, radius, mat, seg = 28) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return part(parent, new THREE.TubeGeometry(curve, seg, radius, 8, false), mat);
}

// 椭圆座圈 / 盖板：带圆角的挤出环，hole 为内孔半径
export function ovalGeo(rx, rz, thick, hole = null, bevel = 0.008) {
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
  if (hole) {
    const path = new THREE.Path();
    path.absellipse(0, 0, hole[0], hole[1], 0, Math.PI * 2, true, 0);
    shape.holes.push(path);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thick, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 28,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}


// 程序化装饰画：画布生成低饱和抽象图案，jsdom 下回落到纯色
const artMats = new Map();
const ART_PALETTES = [
  ['#ded4c3', '#f2ece2', '#b5724f', '#8e9885', '#5e5a55'],
  ['#e7e0d4', '#f4efe6', '#8c9a8b', '#c9a26b', '#6b6b60'],
  ['#e3ddd5', '#f3eee6', '#68798a', '#c4a17c', '#7f746b'],
];
export function artCanvasMaterial(variant = 0) {
  const key = variant % ART_PALETTES.length;
  if (artMats.has(key)) return artMats.get(key);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  const x = isJsdom ? null : c.getContext?.('2d');
  if (!x) {
    const flat = std('#c9bfae', 0.9);
    artMats.set(key, flat);
    return flat;
  }
  const [bg0, bg1, shapeA, shapeB, shapeC] = ART_PALETTES[key];
  const grad = x.createLinearGradient(0, 0, 512, 320);
  grad.addColorStop(0, bg0);
  grad.addColorStop(1, bg1);
  x.fillStyle = grad;
  x.fillRect(0, 0, 512, 320);
  x.fillStyle = shapeA;
  x.beginPath();
  x.arc(155, 235, 105, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = shapeB;
  x.fillRect(235, 55, 190, 160);
  x.fillStyle = shapeC;
  x.beginPath();
  x.arc(365, 245, 58, 0, Math.PI * 2);
  x.fill();
  const img = x.getImageData(0, 0, 512, 320);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 10;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
  artMats.set(key, mat);
  return mat;
}

// 带细木框的挂画，正面朝 +Z
export function framedArt(w, h, variant = 0) {
  const g = new THREE.Group();
  part(g, RB(w + 0.07, h + 0.07, 0.026, 0.008), MAT.walnut, 0, 0, 0);
  part(g, B(w, h, 0.008), artCanvasMaterial(variant), 0, 0, 0.017);
  return g;
}

const PLUME_GEO = new THREE.SphereGeometry(1, 7, 6);

// 单人位餐具：编织餐垫、瓷盘、布餐巾和玻璃杯
export function placeSetting(g, x, z, y, rotY = 0) {
  const s = new THREE.Group();
  s.position.set(x, y, z);
  s.rotation.y = rotY;
  g.add(s);
  part(s, CYL(0.135, 0.135, 0.006, 28), MAT.basket, 0, 0.003, 0);
  part(s, LATHE([
    [0, 0.006], [0.085, 0.006], [0.106, 0.014], [0.112, 0.024], [0.104, 0.027], [0.086, 0.017], [0, 0.013],
  ], 28), MAT.ceramic, 0, 0.008, 0);
  part(s, RB(0.1, 0.012, 0.11, 0.004), MAT.cushionSage, 0.01, 0.044, 0, 0, 0.18, 0);
  part(s, RB(0.012, 0.005, 0.15, 0.002), MAT.steel, -0.155, 0.008, 0.01);
  part(s, RB(0.012, 0.005, 0.15, 0.002), MAT.steel, 0.155, 0.008, 0.01);
  part(s, new THREE.CylinderGeometry(0.032, 0.026, 0.095, 16, 1, true), MAT.cup, 0.17, 0.048, -0.1);
  return s;
}

// 餐桌中心摆件：陶瓶 + 几枝干花
export function centerpiece(g, y, ox = 0, oz = 0) {
  part(g, LATHE([[0.03, 0], [0.07, 0.015], [0.09, 0.07], [0.07, 0.15], [0.05, 0.19], [0.055, 0.21]]), MAT.ceramic, ox, y, oz);
  const stems = [
    [-0.03, 0.01, 0.28, 0.12],
    [0.035, -0.02, 0.34, -0.16],
    [0.0, 0.035, 0.24, 0.04],
  ];
  for (const [x, z, h, tilt] of stems) {
    const stem = part(g, CYL(0.003, 0.004, h, 6), MAT.driedStem, ox + x, y + 0.2 + h / 2, oz + z);
    stem.rotation.z = tilt;
    const topX = ox + x + Math.sin(tilt) * h * 0.5;
    const topY = y + 0.2 + Math.cos(tilt) * h;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const t = k / 6;
        const plume = new THREE.Mesh(PLUME_GEO, MAT.pampas);
        plume.scale.set(0.007 + 0.002 * Math.sin(k * 2.1), 0.038 - 0.016 * t, 0.007);
        plume.position.set(
          topX + side * (0.008 + 0.022 * t),
          topY + 0.035 - 0.065 * t,
          oz + z + side * (0.008 + 0.012 * t),
        );
        plume.rotation.set(0.12, side * 0.4, side * (0.45 + 0.65 * t));
        plume.castShadow = true;
        g.add(plume);
      }
    }
  }
}

