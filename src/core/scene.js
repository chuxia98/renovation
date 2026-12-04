import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { setSkyTexture } from '../textures.js';

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
// PCFSoft 保留清晰遮挡边界；VSM 在低角度日照下会把门扇阴影滤穿到门外。
// 墙顶交界处需在实际视图中复核。
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// 场景基本是静态的：相机移动不影响阴影贴图，只有太阳位移、
// 家具/门窗几何变化时才需要重算（每帧可省掉一千多次绘制调用）
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.76;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('app').appendChild(renderer.domElement);

// 阴影贴图标脏：太阳移动、家具/门窗几何变化后调用一次即可，
// 下一次渲染会把太阳阴影重绘一遍，其余帧直接复用
export function invalidateShadows() {
  renderer.shadowMap.needsUpdate = true;
}

export const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe4edf2, 22, 95);

// 场景最大有效视距由天空壳层（半径 90m）和雾（95m）决定；
// 收紧深度范围，减少俯视远景中相邻墙面/地面的深度精度闪烁。
export const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.1, 130);

// 真实晴天 HDRI：Poly Haven / Kloofendal 48d Partly Cloudy (Pure Sky), CC0
// 默认不下载：设置里开启 HDR 环境贴图后才按需加载，省掉首屏 2.1MB
export let envTexture = null;
export let hdriTexture = null;
let hdriLoading = null;

export function loadHdri() {
  if (hdriLoading) return hdriLoading;
  hdriLoading = (async () => {
    const hdri = await new RGBELoader().loadAsync(
      `${import.meta.env.BASE_URL}hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr`,
    );
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    envTexture = pmrem.fromEquirectangular(hdri).texture;
    pmrem.dispose();
    hdri.mapping = THREE.EquirectangularReflectionMapping;
    setSkyTexture(hdri);
    hdriTexture = hdri;
    return { envTexture, hdriTexture };
  })();
  hdriLoading.catch(() => { hdriLoading = null; });
  return hdriLoading;
}
