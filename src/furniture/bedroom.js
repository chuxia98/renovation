import * as THREE from 'three';
import { part, MAT, B, RB, CYL, LATHE, BOOK_MATS, clothBox, drapeCloth, cushion, framedArt } from './core.js';

function bedding(g, width, length, top = 0.3) {
  const mTop = top + 0.19;
  // 床垫比床架窄一圈，床沿露出一道 4cm 的边框
  part(g, RB(width - 0.07, 0.19, length - 0.07, 0.04), MAT.mattress, 0, top + 0.095, 0.02);
  part(g, clothBox(width - 0.02, 0.03, length - 0.05, 0.014, 0.004, 0.5), MAT.sheet, 0, mTop + 0.004, 0.02);

  // 被子：被面比床垫高 10cm，从床头约 0.4m 处铺到床尾，三面垂过床垫侧沿
  const dLen = length * 0.68;
  const dZ = length * 0.13;
  const dTop = mTop + 0.1;
  const dThick = 0.09;
  part(g, clothBox(width + 0.03, dThick, dLen, 0.045, 0.015, 0.4), MAT.duvet, 0, dTop - dThick / 2, dZ);
  // 垂边只垂到床垫中段，露出床垫与床架，三层高度分明
  const flapH = 0.16;
  for (const s of [-1, 1]) {
    const flap = part(g, clothBox(0.035, flapH, dLen, 0.014, 0.008, s + 1.3), MAT.duvet, s * (width / 2 - 0.008), dTop - 0.015 - flapH / 2, dZ);
    flap.rotation.z = s * 0.035;
  }
  const footFlap = part(g, clothBox(width + 0.08, flapH, 0.035, 0.014, 0.008, 2.2), MAT.duvet, 0, dTop - 0.015 - flapH / 2, dZ + dLen / 2 - 0.008);
  footFlap.rotation.x = -0.035;

  // 床头翻折的床单：薄薄压在被沿上，形成明确的层次
  const foldZ = dZ - dLen / 2 + 0.1;
  part(g, clothBox(width + 0.05, 0.035, 0.34, 0.016, 0.005, 3.1), MAT.pillow, 0, dTop + 0.012, foldZ);
  part(g, clothBox(width + 0.03, 0.025, 0.1, 0.01, 0.004, 3.5), MAT.pillow, 0, dTop + 0.03, foldZ + 0.2);

  // 床尾搭毯：从被面翻过床尾自然下垂，下摆轻微起伏
  part(g, drapeCloth(width * 0.74, 0.46, 0.26, 4.2), MAT.throw, 0, dTop + 0.022, dZ + dLen / 2 - 0.015);

  // 两只睡枕 + 两个装饰靠垫
  const pw = (width - 0.24) / 2;
  const pz = -length / 2 + 0.24;
  for (const s of [-1, 1]) {
    cushion(g, pw - 0.05, 0.4, 0.21, MAT.pillow, s * (pw / 2 + 0.02), mTop + 0.17, pz + s * 0.01, -0.32, 0, s * 0.025);
  }
  cushion(g, 0.42, 0.36, 0.16, MAT.cushionSage, -0.26, mTop + 0.15, pz + 0.2, -0.45, 0.12, 0.05);
  cushion(g, 0.42, 0.36, 0.16, MAT.cushionRust, 0.26, mTop + 0.15, pz + 0.2, -0.47, -0.1, -0.04);
}

export function bedWood(width, length) {
  const g = new THREE.Group();
  // 锥形木腿 + 侧板：床架离地 12cm，侧面能看见床下阴影
  for (const x of [-width / 2 + 0.12, width / 2 - 0.12]) {
    for (const z of [-length / 2 + 0.12, length / 2 - 0.12]) {
      part(g, CYL(0.03, 0.021, 0.12, 10), MAT.walnut, x, 0.06, z);
    }
  }
  part(g, RB(width, 0.22, length, 0.03), MAT.walnut, 0, 0.22, 0);
  for (const s of [-1, 1]) part(g, RB(0.045, 0.08, length - 0.08, 0.012), MAT.oak, s * (width / 2 - 0.005), 0.3, 0.02);
  // 木条床头：立柱 + 上下横梁 + 竖向细条
  const hz = -length / 2 - 0.045;
  for (const s of [-1, 1]) part(g, RB(0.06, 1.06, 0.09, 0.015), MAT.walnut, s * (width / 2 - 0.035), 0.53, hz);
  part(g, RB(width, 0.09, 0.09, 0.02), MAT.walnut, 0, 0.985, hz);
  part(g, RB(width, 0.05, 0.09, 0.015), MAT.oak, 0, 0.4, hz);
  const slats = 9;
  for (let i = 0; i < slats; i++) {
    const x = -width / 2 + 0.12 + (i * (width - 0.24)) / (slats - 1);
    part(g, RB(0.032, 0.5, 0.035, 0.01), MAT.paleWood, x, 0.675, hz);
  }
  const aw = Math.min(1.15, width - 0.15);
  const art = framedArt(aw, aw * 0.5, 2);
  art.position.set(0, 1.55, hz + 0.03);
  g.add(art);
  bedding(g, width, length, 0.33);
  return g;
}

export function bedUpholstered(width, length) {
  const g = new THREE.Group();
  // 内收踢脚：床架离地 10cm，床下有一道深色阴影
  part(g, B(width - 0.3, 0.1, length - 0.3), MAT.black, 0, 0.05, 0.02);
  part(g, RB(width, 0.2, length, 0.03), MAT.fabricBeige, 0, 0.2, 0);
  // 通道软包床头
  const hh = 1.06;
  const hz = -length / 2 - 0.05;
  const panels = Math.max(2, Math.round(width / 0.42));
  const panelW = (width + 0.02) / panels;
  for (let i = 0; i < panels; i++) {
    const x = -(width + 0.02) / 2 + panelW * (i + 0.5);
    part(g, RB(panelW - 0.014, 0.88, 0.13, 0.05), MAT.fabricBeige, x, 0.58, hz);
  }
  // 软包之间的竖向压条
  for (let i = 1; i < panels; i++) {
    const x = -(width + 0.02) / 2 + panelW * i;
    part(g, CYL(0.007, 0.007, 0.86, 8), MAT.fabricBeige, x, 0.58, hz + 0.068);
  }
  // 顶部横向压顶，比软包略厚，形成一条清晰的收边
  part(g, RB(width + 0.05, 0.08, 0.16, 0.03), MAT.fabricBeige, 0, 1.03, hz);
  const aw = Math.min(1.15, width - 0.15);
  const art = framedArt(aw, aw * 0.5, 0);
  art.position.set(0, 1.6, hz + 0.05);
  g.add(art);
  bedding(g, width, length, 0.3);
  return g;
}

export function bedFloating(width, length) {
  const g = new THREE.Group();
  // 深藏的内收底座：床体看起来是悬空的
  part(g, B(width - 0.5, 0.1, length - 0.5), MAT.black, 0, 0.05, 0.02);
  part(g, RB(width, 0.22, length, 0.025), MAT.paleWood, 0, 0.21, 0);
  part(g, RB(width - 0.08, 0.03, length - 0.08, 0.012), MAT.shadow, 0, 0.325, 0.01);
  const hz = -length / 2 - 0.035;
  part(g, RB(width + 0.04, 0.9, 0.08, 0.025), MAT.walnut, 0, 0.5, hz);
  part(g, RB(width + 0.12, 0.045, 0.1, 0.02), MAT.oak, 0, 0.965, hz);
  const aw = Math.min(1.15, width - 0.15);
  const art = framedArt(aw, aw * 0.5, 1);
  art.position.set(0, 1.5, hz + 0.03);
  g.add(art);
  bedding(g, width, length, 0.33);
  return g;
}

function addTableLamp(g, y) {
  part(g, LATHE([[0.02, 0], [0.055, 0.005], [0.07, 0.04], [0.06, 0.08], [0.025, 0.1], [0.012, 0.12]]), MAT.ceramic, 0, y, 0);
  part(g, CYL(0.008, 0.008, 0.12, 8), MAT.brass, 0, y + 0.17, 0);
  part(g, new THREE.CylinderGeometry(0.08, 0.115, 0.15, 24, 1, true), MAT.shade, 0, y + 0.28, 0);
  part(g, new THREE.SphereGeometry(0.022, 12, 8), MAT.lampWarm, 0, y + 0.26, 0);
  const light = new THREE.PointLight(0xffd8a8, 0.85, 2.4, 2);
  light.position.set(0, y + 0.26, 0);
  g.add(light);
}

export function nightstandDrawer() {
  const g = new THREE.Group();
  part(g, B(0.36, 0.035, 0.32), MAT.shadow, 0, 0.0175, 0);
  part(g, RB(0.45, 0.36, 0.4, 0.012), MAT.oak, 0, 0.22, 0);
  part(g, RB(0.47, 0.03, 0.42, 0.008), MAT.walnut, 0, 0.415, 0);
  for (const y of [0.15, 0.31]) {
    part(g, RB(0.4, 0.145, 0.018, 0.006), MAT.paleWood, 0, y, 0.203);
    part(g, CYL(0.011, 0.011, 0.022, 10), MAT.brass, 0, y, 0.218, Math.PI / 2);
  }
  addTableLamp(g, 0.43);
  return g;
}

export function nightstandRound() {
  const g = new THREE.Group();
  part(g, CYL(0.18, 0.18, 0.03, 28), MAT.shadow, 0, 0.015, 0);
  part(g, CYL(0.21, 0.21, 0.36, 32), MAT.oak, 0, 0.21, 0);
  part(g, CYL(0.23, 0.23, 0.03, 32), MAT.walnut, 0, 0.405, 0);
  part(g, new THREE.TorusGeometry(0.211, 0.003, 6, 40), MAT.shadow, 0, 0.27, 0, Math.PI / 2);
  part(g, CYL(0.012, 0.012, 0.02, 10), MAT.brass, 0, 0.27, 0.215, Math.PI / 2);
  addTableLamp(g, 0.42);
  return g;
}

export function nightstandOpen() {
  const g = new THREE.Group();
  for (const x of [-0.19, 0.19]) {
    for (const z of [-0.15, 0.15]) part(g, B(0.03, 0.42, 0.03), MAT.walnut, x, 0.21, z);
  }
  part(g, RB(0.45, 0.03, 0.36, 0.008), MAT.oak, 0, 0.42, 0);
  part(g, RB(0.39, 0.02, 0.3, 0.006), MAT.oak, 0, 0.15, 0);
  part(g, B(0.2, 0.16, 0.14), BOOK_MATS[1], -0.08, 0.51, 0);
  part(g, B(0.18, 0.13, 0.13), BOOK_MATS[3], -0.07, 0.665, 0.005, 0, 0.15);
  part(g, CYL(0.045, 0.05, 0.1, 14), MAT.ceramic, 0.13, 0.485, 0.02);
  return g;
}

// 衣柜公共柜体：内收踢脚、奶油色柜身，顶部与柜门齐平不留出挑
function wardrobeShell(g) {
  // 柜体离地 9cm，踢脚内收，落地处有一道清晰阴影
  part(g, B(1.46, 0.09, 0.5), MAT.shadow, 0, 0.045, -0.03);
  part(g, RB(1.6, 1.96, 0.6, 0.012), MAT.cream, 0, 1.07, 0);
  // 柜门不做到顶，顶部留 7mm 暗缝
  part(g, B(1.58, 0.008, 0.01), MAT.shadow, 0, 2.047, 0.302);
}

export function wardrobeFlat() {
  const g = new THREE.Group();
  wardrobeShell(g);
  // 门后整片深色背衬：门缝里透出的才是暗线，而不是奶油色柜体
  part(g, B(1.585, 1.955, 0.006), MAT.shadow, 0, 1.0715, 0.297);
  const doorW = 0.789;
  for (const x of [-0.3975, 0.3975]) {
    // 2cm 厚的门板，四周留 7mm 缝
    part(g, RB(doorW, 1.943, 0.02, 0.005), MAT.paleWood, x, 1.0715, 0.31);
    // 凸起的 Shaker 边框 + 中横框，让门板有真实的凹凸
    part(g, RB(doorW, 0.05, 0.014, 0.004), MAT.paleWood, x, 2.018, 0.327);
    part(g, RB(doorW, 0.05, 0.014, 0.004), MAT.paleWood, x, 0.125, 0.327);
    part(g, RB(doorW, 0.042, 0.014, 0.004), MAT.paleWood, x, 1.0715, 0.327);
    for (const s of [-1, 1]) {
      part(g, RB(0.05, 1.943, 0.014, 0.004), MAT.paleWood, x + s * (doorW / 2 - 0.025), 1.0715, 0.327);
    }
    // 长条金属拉手，装在靠近中缝一侧，离门板 3cm
    const hx = x + (x < 0 ? 0.3 : -0.3);
    part(g, CYL(0.01, 0.01, 0.36, 10), MAT.metal, hx, 1.32, 0.352);
    for (const y of [1.16, 1.48]) {
      part(g, CYL(0.006, 0.006, 0.028, 8), MAT.metal, hx, y, 0.341, Math.PI / 2);
    }
  }
  return g;
}

export function wardrobeSlat() {
  const g = new THREE.Group();
  wardrobeShell(g);
  part(g, B(1.585, 1.955, 0.006), MAT.shadow, 0, 1.0715, 0.297);
  const doorW = 0.789;
  for (const x of [-0.3975, 0.3975]) {
    // 每扇门是 2cm 厚门框，中间嵌竖向板条
    part(g, RB(doorW, 1.943, 0.02, 0.005), MAT.paleWood, x, 1.0715, 0.31);
    // 板条背衬，缝隙里是深色
    part(g, B(doorW - 0.08, 1.82, 0.006), MAT.slatGap, x, 1.0715, 0.322);
    for (let i = 0; i < 9; i++) {
      part(g, RB(0.06, 1.8, 0.024, 0.009), MAT.paleWood, x - 0.324 + i * 0.081, 1.0715, 0.325);
    }
    part(g, RB(doorW, 0.06, 0.03, 0.008), MAT.paleWood, x, 2.01, 0.324);
    part(g, RB(doorW, 0.06, 0.03, 0.008), MAT.paleWood, x, 0.13, 0.324);
    const hx = x + (x < 0 ? 0.3 : -0.3);
    part(g, CYL(0.01, 0.01, 0.36, 10), MAT.metal, hx, 1.32, 0.352);
    for (const y of [1.16, 1.48]) part(g, CYL(0.006, 0.006, 0.028, 8), MAT.metal, hx, y, 0.341, Math.PI / 2);
  }
  return g;
}

export function wardrobeGlass() {
  const g = new THREE.Group();
  wardrobeShell(g);
  // 内胆：背板、层板、挂衣杆和叠放衣物
  part(g, RB(1.5, 1.9, 0.02, 0.006), MAT.paleWood, 0, 1.08, -0.275);
  part(g, RB(1.48, 0.03, 0.5, 0.006), MAT.walnut, 0, 1.06, -0.01);
  part(g, CYL(0.012, 0.012, 1.42, 10), MAT.metal, 0, 1.66, -0.08, 0, 0, Math.PI / 2);
  for (const x of [-0.42, 0.36]) {
    part(g, RB(0.34, 0.07, 0.4, 0.02), MAT.fabricBeige, x, 1.105, -0.02);
    part(g, RB(0.3, 0.2, 0.24, 0.03), MAT.duvetAccent, x + 0.25, 1.56, -0.03);
  }
  // 玻璃门 + 窄金属框，与板式门保持同一套 7mm 门缝
  const doorW = 0.789;
  for (const x of [-0.3975, 0.3975]) {
    part(g, RB(doorW, 1.943, 0.012, 0.004), MAT.glass, x, 1.0715, 0.31);
    part(g, RB(doorW, 0.05, 0.02, 0.004), MAT.paleWood, x, 2.018, 0.318);
    part(g, RB(doorW, 0.05, 0.02, 0.004), MAT.paleWood, x, 0.125, 0.318);
    for (const s of [-1, 1]) {
      part(g, RB(0.05, 1.943, 0.02, 0.004), MAT.paleWood, x + s * (doorW / 2 - 0.025), 1.0715, 0.318);
    }
    const hx = x + (x < 0 ? 0.3 : -0.3);
    part(g, CYL(0.01, 0.01, 0.36, 10), MAT.metal, hx, 1.32, 0.342);
    for (const y of [1.16, 1.48]) {
      part(g, CYL(0.006, 0.006, 0.028, 8), MAT.metal, hx, y, 0.331, Math.PI / 2);
    }
  }
  return g;
}
