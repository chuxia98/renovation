import * as THREE from 'three';

// Poly Haven CC0 扫描模型：只做尺寸归一化与落地处理，
// 加载失败时调用方回落到程序化家具，离线测试环境不会触发网络请求。

const BASE = import.meta.env.BASE_URL;

const DEFS = {
  tvCabinet: {
    file: 'models/modern_wooden_cabinet/modern_wooden_cabinet_1k.gltf',
    width: 2.42,
    rotY: 0,
  },
  coffeeRound: {
    file: 'models/coffee_table_round_01/coffee_table_round_01_1k.gltf',
    width: 1.15,
    rotY: 0,
  },
  sideTable: {
    file: 'models/side_table_01/side_table_01_1k.gltf',
    width: 0.5,
    rotY: 0,
  },
  armchair: {
    file: 'models/modern_arm_chair_01/modern_arm_chair_01_1k.gltf',
    width: 0.78,
    rotY: 0,
  },
};

const scanned = new Map();
let loading = null;

function prepare(scene, def) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  if (!size.x) throw new Error('empty model');

  // 统一按宽度缩放，保持真实比例；再居中对齐，底面落到 y=0
  scene.scale.setScalar(def.width / size.x);
  scene.updateMatrixWorld(true);
  const scaled = new THREE.Box3().setFromObject(scene);
  const center = scaled.getCenter(new THREE.Vector3());
  scene.position.set(
    scene.position.x - center.x,
    scene.position.y - scaled.min.y,
    scene.position.z - center.z,
  );

  scene.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.envMapIntensity = 0.55;
      if (mat.map) mat.map.anisotropy = 8;
    }
  });

  const group = new THREE.Group();
  group.name = 'scan';
  group.rotation.y = def.rotY;
  group.add(scene);
  return group;
}

// 每次取用都返回独立克隆，家具摆放/幽灵模式不会互相影响
export function scanFurniture(key) {
  const model = scanned.get(key);
  return model ? model.clone(true) : null;
}

export function loadFurnitureModels(onProgress) {
  if (loading) return loading;
  loading = (async () => {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    await Promise.all(
      Object.entries(DEFS).map(async ([key, def]) => {
        try {
          const gltf = await loader.loadAsync(BASE + def.file);
          scanned.set(key, prepare(gltf.scene, def));
        } catch (err) {
          // 资源缺失或网络异常时静默回落，不阻塞进入漫游
          console.warn('[models] failed to load', key, err);
        } finally {
          onProgress?.();
        }
      }),
    );
  })();
  return loading;
}
