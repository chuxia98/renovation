import * as THREE from 'three';
import { part, MAT, RB, CYL, clothBox, cushion, tube, framedArt } from './core.js';

export function sofaStraight(w = 2.1, seats = 2) {
  const g = new THREE.Group();
  const armW = 0.17;
  const legH = 0.11;
  const inner = w - armW * 2;
  const cw = (inner - 0.02 * (seats - 1)) / seats;

  // 锥形木腿：座体整体离地 11cm，不再是贴地的一块软包墩
  for (const x of [-(w / 2 - 0.12), w / 2 - 0.12]) {
    for (const z of [-0.3, 0.3]) {
      const leg = part(g, CYL(0.024, 0.017, legH, 10), MAT.walnut, x, legH / 2, z);
      leg.rotation.z = x * 0.06;
      leg.rotation.x = z * 0.06;
    }
  }
  // 座框：前沿比坐垫内收 2cm，坐垫悬出后下方自然出现一道暗缝
  part(g, RB(w - 0.04, 0.15, 0.72, 0.02), MAT.fabricGray, 0, legH + 0.075, 0);
  // 靠背板顶 0.74m
  part(g, RB(w, 0.63, 0.15, 0.025), MAT.fabricGray, 0, 0.425, -0.365);
  // 扶手顶 0.635m，明显低于靠背，顶垫单独做成圆角软包
  for (const x of [-(w / 2 - armW / 2), w / 2 - armW / 2]) {
    part(g, RB(armW, 0.44, 0.8, 0.03), MAT.fabricGray, x, 0.33, 0);
    part(g, RB(armW + 0.02, 0.1, 0.82, 0.04), MAT.fabricGray, x, 0.585, 0);
  }
  // 坐垫：15cm 厚、之间留 2cm 缝，前沿略悬出座框
  for (let i = 0; i < seats; i++) {
    const x = -inner / 2 + cw / 2 + i * (cw + 0.02);
    part(g, clothBox(cw, 0.15, 0.72, 0.055, 0.009, i + 2), MAT.fabricBeige, x, 0.365, 0.02);
    // 靠背垫落在坐垫上、略高出靠背板，后仰 8°
    const bc = part(g, clothBox(cw - 0.02, 0.34, 0.17, 0.06, 0.006, i + 4), MAT.fabricBeige, x, 0.61, -0.25);
    bc.rotation.x = -0.14;
  }
  cushion(g, 0.38, 0.34, 0.15, MAT.cushionSage, -w / 4, 0.61, -0.09, -0.32, 0.2, 0.14);
  cushion(g, 0.38, 0.34, 0.15, MAT.cushionRust, w / 4, 0.6, -0.09, -0.36, -0.18, -0.1);
  return g;
}

export function sofaCorner() {
  const g = new THREE.Group();
  const legH = 0.11;
  for (const x of [-1.23, -0.1, 1.23]) {
    for (const z of [-0.79, -0.05]) {
      const leg = part(g, CYL(0.026, 0.018, legH, 10), MAT.walnut, x, legH / 2, z);
      leg.rotation.z = x * 0.05;
      leg.rotation.x = z * 0.05;
    }
  }
  for (const x of [0.35, 1.23]) {
    const leg = part(g, CYL(0.026, 0.018, legH, 10), MAT.walnut, x, legH / 2, 0.78);
    leg.rotation.z = x * 0.04;
  }

  // 主段 + 贵妃榻两段座框，前沿收进 2cm
  part(g, RB(2.56, 0.15, 0.85, 0.02), MAT.fabricGray, 0, 0.185, -0.405);
  part(g, RB(0.98, 0.15, 0.78, 0.02), MAT.fabricGray, 0.79, 0.185, 0.41);
  // 靠背板顶 0.74m
  part(g, RB(2.56, 0.63, 0.15, 0.025), MAT.fabricGray, 0, 0.425, -0.775);
  // 左扶手：顶 0.635m，带独立圆角顶垫
  part(g, RB(0.17, 0.44, 0.85, 0.03), MAT.fabricGray, -1.215, 0.33, -0.405);
  part(g, RB(0.19, 0.1, 0.87, 0.04), MAT.fabricGray, -1.215, 0.585, -0.405);
  // 贵妃榻尾端的低矮围边，比坐垫略低
  part(g, RB(0.98, 0.3, 0.16, 0.05), MAT.fabricGray, 0.79, 0.26, 0.78);

  // 主段坐垫（两块，中间留缝）
  for (const x of [-0.57, 0.57]) {
    part(g, clothBox(1.12, 0.15, 0.74, 0.055, 0.009, x * 10), MAT.fabricBeige, x, 0.365, -0.36);
  }
  // 贵妃榻坐垫
  part(g, clothBox(0.96, 0.16, 0.78, 0.06, 0.01, 3), MAT.fabricBeige, 0.79, 0.37, 0.41);
  // 靠背垫：右侧一块做到转角，填满 L 形
  const bcL = part(g, clothBox(1.1, 0.34, 0.17, 0.06, 0.006, 1.2), MAT.fabricBeige, -0.57, 0.61, -0.615);
  bcL.rotation.x = -0.14;
  const bcR = part(g, clothBox(1.24, 0.34, 0.17, 0.06, 0.006, 2.4), MAT.fabricBeige, 0.665, 0.61, -0.615);
  bcR.rotation.x = -0.14;

  cushion(g, 0.4, 0.36, 0.16, MAT.cushionSage, -0.85, 0.62, -0.42, -0.36, 0.25, 0.12);
  cushion(g, 0.4, 0.36, 0.16, MAT.cushionRust, -0.2, 0.61, -0.42, -0.38, -0.2, -0.1);
  cushion(g, 0.36, 0.32, 0.14, MAT.pillow, 0.79, 0.61, -0.16, -0.34, -0.3, 0.12);

  // 沙发背后的挂画，填补大面积空墙
  const art = framedArt(1.18, 0.6, 1);
  art.position.set(0, 1.56, -0.86);
  g.add(art);
  return g;
}

export function armchairLounge() {
  const g = new THREE.Group();
  for (const x of [-0.34, 0.34]) {
    for (const z of [-0.32, 0.32]) part(g, CYL(0.022, 0.022, 0.12, 10), MAT.walnut, x, 0.06, z);
  }
  part(g, RB(0.85, 0.2, 0.85, 0.04), MAT.fabricBeige, 0, 0.22, 0);
  part(g, RB(0.66, 0.15, 0.64, 0.05), MAT.fabricBeige, 0, 0.39, 0.04);
  part(g, RB(0.85, 0.5, 0.18, 0.06), MAT.fabricBeige, 0, 0.57, -0.33);
  for (const x of [-0.39, 0.39]) part(g, RB(0.14, 0.42, 0.85, 0.05), MAT.fabricBeige, x, 0.34, 0);
  return g;
}

export function armchairShell() {
  const g = new THREE.Group();
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.2, 0.2]) part(g, CYL(0.022, 0.017, 0.4, 10), MAT.walnut, x, 0.2, z);
  }
  part(g, new THREE.CylinderGeometry(0.38, 0.34, 0.6, 28, 1, true, 0.62, Math.PI * 2 - 1.24), MAT.basket, 0, 0.66, 0);
  part(g, CYL(0.32, 0.3, 0.12, 28), MAT.fabricBeige, 0, 0.42, 0);
  part(g, RB(0.5, 0.34, 0.12, 0.05), MAT.basketLight, 0, 0.68, -0.22, -0.15);
  return g;
}

export function armchairRattan() {
  const g = new THREE.Group();
  for (const x of [-0.3, 0.3]) {
    for (const z of [-0.27, 0.27]) part(g, CYL(0.022, 0.016, 0.42, 10), MAT.oak, x, 0.21, z);
  }
  part(g, RB(0.72, 0.06, 0.68, 0.02), MAT.oak, 0, 0.44, 0);
  part(g, clothBox(0.62, 0.1, 0.6, 0.04, 0.004, 1), MAT.fabricBeige, 0, 0.5, 0.02);

  for (const x of [-0.33, 0.33]) {
    const post = part(g, CYL(0.022, 0.02, 0.62, 10), MAT.oak, x, 0.75, -0.3);
    post.rotation.x = -0.06;
  }
  part(g, CYL(0.022, 0.022, 0.68, 10), MAT.oak, 0, 1.04, -0.335, 0, 0, Math.PI / 2);
  part(g, CYL(0.022, 0.022, 0.68, 10), MAT.oak, 0, 0.5, -0.29, 0, 0, Math.PI / 2);

  for (let i = 0; i <= 10; i++) {
    part(g, CYL(0.007, 0.007, 0.5, 6), MAT.paleWood, -0.29 + i * 0.058, 0.77, -0.305);
  }
  for (const y of [0.62, 0.74, 0.86, 0.98]) {
    part(g, CYL(0.006, 0.006, 0.6, 6), MAT.paleWood, 0, y, -0.307, 0, 0, Math.PI / 2);
  }
  for (const s of [-1, 1]) {
    tube(g, [[s * 0.32, 0.45, 0.24], [s * 0.34, 0.55, 0.05], [s * 0.34, 0.62, -0.25]], 0.018, MAT.oak);
  }
  cushion(g, 0.36, 0.34, 0.12, MAT.cushionSage, 0, 0.72, -0.14, -0.4, 0, 0.04);
  return g;
}

// 三条餐椅共用：微外撇的锥形腿与前/后横撑
function chairLegs(g, mat, spread = 0.14) {
  for (const x of [-0.18, 0.18]) {
    for (const z of [-0.18, 0.18]) {
      const leg = part(g, CYL(0.017, 0.012, 0.45, 10), mat, x, 0.225, z);
      leg.rotation.z = -x * spread;
      leg.rotation.x = z * spread;
    }
  }
  for (const z of [-0.16, 0.16]) {
    part(g, CYL(0.0065, 0.0065, 0.33, 8), mat, 0, 0.16, z, 0, 0, Math.PI / 2);
  }
}

export function chairFabric() {
  const g = new THREE.Group();
  chairLegs(g, MAT.walnut, 0.16);
  // 座框 + 软包坐垫
  part(g, RB(0.43, 0.045, 0.43, 0.012), MAT.walnut, 0, 0.435, 0);
  part(g, clothBox(0.45, 0.075, 0.45, 0.022, 0.004, 1.2), MAT.fabricBeige, 0, 0.49, 0.004);
  // 靠背立柱、上横梁与软包背板
  for (const x of [-0.18, 0.18]) {
    const stile = part(g, RB(0.036, 0.5, 0.042, 0.012), MAT.walnut, x, 0.69, -0.195);
    stile.rotation.x = -0.09;
  }
  const top = part(g, RB(0.41, 0.055, 0.048, 0.014), MAT.walnut, 0, 0.925, -0.218);
  top.rotation.x = -0.09;
  const back = part(g, clothBox(0.34, 0.33, 0.06, 0.022, 0.004, 2.1), MAT.fabricBeige, 0, 0.715, -0.196);
  back.rotation.x = -0.09;
  for (const x of [-0.095, 0.095]) {
    part(g, new THREE.SphereGeometry(0.011, 10, 8), MAT.fabricDark, x, 0.72, -0.161);
  }
  return g;
}

export function chairWood() {
  const g = new THREE.Group();
  chairLegs(g, MAT.walnut, 0.14);
  part(g, RB(0.44, 0.045, 0.43, 0.012), MAT.oak, 0, 0.435, 0);
  for (const x of [-0.185, 0.185]) {
    const stile = part(g, RB(0.034, 0.5, 0.04, 0.012), MAT.walnut, x, 0.69, -0.195);
    stile.rotation.x = -0.08;
  }
  const top = part(g, RB(0.42, 0.055, 0.045, 0.014), MAT.oak, 0, 0.925, -0.216);
  top.rotation.x = -0.08;
  for (const y of [0.71, 0.79, 0.87]) {
    const slat = part(g, RB(0.37, 0.038, 0.022, 0.008), MAT.oak, 0, y, -0.2);
    slat.rotation.x = -0.08;
  }
  return g;
}

export function chairRattan() {
  const g = new THREE.Group();
  chairLegs(g, MAT.oak, 0.15);
  part(g, RB(0.43, 0.045, 0.42, 0.012), MAT.oak, 0, 0.435, 0);
  part(g, clothBox(0.4, 0.065, 0.39, 0.022, 0.004, 1.4), MAT.fabricBeige, 0, 0.487, 0.01);
  for (const x of [-0.18, 0.18]) {
    const stile = part(g, RB(0.034, 0.52, 0.038, 0.012), MAT.oak, x, 0.69, -0.195);
    stile.rotation.x = -0.06;
  }
  const top = part(g, RB(0.4, 0.045, 0.042, 0.014), MAT.oak, 0, 0.925, -0.213);
  top.rotation.x = -0.06;
  for (let i = 0; i <= 8; i++) {
    const x = -0.16 + i * 0.04;
    const reed = part(g, CYL(0.007, 0.007, 0.38, 6), MAT.paleWood, x, 0.725, -0.2);
    reed.rotation.x = -0.06;
  }
  for (const y of [0.58, 0.68, 0.78, 0.88]) {
    part(g, CYL(0.0065, 0.0065, 0.37, 6), MAT.paleWood, 0, y, -0.203, 0, 0, Math.PI / 2);
  }
  return g;
}

