import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { t } from '../i18n.js';
import { toast } from './toast.js';

// 等两帧：先让“加载中/构建中”文案完成绘制，再做同步的 BVH 构建
const nextFrame = () => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
});

function activeMaterials(object, list, seen) {
  if (!object.material) return;
  const mats = Array.isArray(object.material) ? object.material : [object.material];
  for (const mat of mats) {
    if (!mat || !mat.isMeshPhysicalMaterial || !mat.transparent || mat.opacity >= 1) continue;
    if (seen.has(mat)) continue;
    seen.add(mat);
    list.push({ mat, transmission: mat.transmission, opacity: mat.opacity, transparent: mat.transparent });
  }
}

export function createPhotoMode({ renderer, scene, camera, controls, sun, sky, loadHdri }) {
  const overlay = document.getElementById('photo-mode');
  const statusEl = document.getElementById('photo-status');
  const saveBtn = document.getElementById('photo-save');
  const closeBtn = document.getElementById('photo-close');

  let pathTracer = null;
  let active = false;
  let starting = false;
  let restoreScene = null;
  let lastStatusAt = 0;
  let mirrorMaterial = null;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  // 光追器只认识 transmission，不认识 transparent/opacity；
  // 若不转换，窗玻璃、杯具、柜门玻璃都会变成不透光的镜面
  function toTransmissive() {
    const list = [];
    const seen = new Set();
    scene.traverse((obj) => activeMaterials(obj, list, seen));
    for (const rec of list) {
      rec.mat.transmission = 1;
      rec.mat.opacity = 1;
      rec.mat.transparent = false;
      rec.mat.needsUpdate = true;
    }
    return list;
  }

  function revert(restore) {
    if (!restore) return;
    scene.environment = restore.env;
    scene.background = restore.background;
    scene.backgroundIntensity = restore.backgroundIntensity;
    sky.visible = restore.skyVisible;
    for (const rec of restore.glass) {
      rec.mat.transmission = rec.transmission;
      rec.mat.opacity = rec.opacity;
      rec.mat.transparent = rec.transparent;
      rec.mat.needsUpdate = true;
    }
    for (const sub of restore.split) {
      sub.parent?.remove(sub);
      sub.geometry.dispose();
    }
    for (const [obj, visible] of restore.hidden) obj.visible = visible;
    for (const [obj, material] of restore.materials) obj.material = material;
    controls.enabled = restore.controlsEnabled;
  }

  // three-gpu-pathtracer 0.0.23 合并几何时按“网格序号”写 group.materialIndex，
  // 材质表却是按材质逐个展开；墙/吊顶是 6 面 6 材质的盒子，多材质网格会让
  // 后续所有材质索引错位（地板拿到玻璃材质、透过地面看到屋外草地）。
  // 这里按 group 拆成单材质子网格，让序号重新对齐。
  function splitMultiMaterialMeshes(restore) {
    const targets = [];
    scene.traverse((obj) => {
      if (obj.isMesh && Array.isArray(obj.material) && obj.material.length > 1) targets.push(obj);
    });
    for (const mesh of targets) {
      const geo = mesh.geometry;
      const parent = mesh.parent;
      if (!geo || !geo.index || !parent) continue;
      mesh.updateMatrix();
      const groups = geo.groups.length
        ? geo.groups
        : [{ start: 0, count: geo.index.count, materialIndex: 0 }];
      for (const group of groups) {
        const mat = mesh.material[group.materialIndex];
        if (!mat) continue;
        // 只复制该 group 的索引，顶点属性保持共享
        const slice = new geo.index.array.constructor(group.count);
        for (let i = 0; i < group.count; i++) {
          slice[i] = geo.index.array[group.start + i];
        }
        const subGeo = new BufferGeometry();
        for (const name in geo.attributes) subGeo.setAttribute(name, geo.attributes[name]);
        subGeo.setIndex(new BufferAttribute(slice, 1));
        const sub = new Mesh(subGeo, mat);
        sub.matrixAutoUpdate = false;
        sub.matrix.copy(mesh.matrix);
        sub.matrixWorldNeedsUpdate = true;
        sub.castShadow = mesh.castShadow;
        sub.receiveShadow = mesh.receiveShadow;
        parent.add(sub);
        restore.split.push(sub);
      }
      restore.hidden.push([mesh, mesh.visible]);
      mesh.visible = false;
    }
  }

  // 家具里的镜子用 Reflector + ShaderMaterial，没有 color 字段，
  // 光追材质转换会直接报错；照片模式下临时换成金属反射面
  function swapUnsupportedMaterials(materials) {
    scene.traverse((obj) => {
      if (!obj.material) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      if (!list.some((m) => m && !('color' in m) && !m.isFogVolumeMaterial)) return;
      if (!mirrorMaterial) {
        mirrorMaterial = new MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.06 });
      }
      materials.push([obj, obj.material]);
      obj.material = mirrorMaterial;
    });
  }

  async function open() {
    if (active || starting) return;
    starting = true;
    document.body.classList.add('photo-mode');
    overlay.classList.remove('hidden');
    saveBtn.disabled = true;
    closeBtn.disabled = true;
    setStatus(t('photo.loading'));

    await nextFrame();

    const restore = {
      env: scene.environment,
      background: scene.background,
      backgroundIntensity: scene.backgroundIntensity,
      skyVisible: sky.visible,
      controlsEnabled: controls.enabled,
      glass: [],
      hidden: [],
      materials: [],
      split: [],
    };

    try {
      const { WebGLPathTracer } = await import('three-gpu-pathtracer');

      sky.visible = false;
      splitMultiMaterialMeshes(restore);
      restore.glass = toTransmissive();
      swapUnsupportedMaterials(restore.materials);
      scene.traverse((obj) => {
        // 接触阴影是贴地透明贴片，光追会把它当成黑色漫反射面
        if (obj.userData.isContactShadow) {
          restore.hidden.push([obj, obj.visible]);
          obj.visible = false;
        }
      });

      controls.unlock();
      controls.enabled = false;

      // 光追直接采样原始等距柱状 HDR；背景亮度随当前日照时刻压暗
      // HDR 默认不下载，进入照片模式时才按需加载
      const hdri = (await loadHdri()).hdriTexture;
      scene.environment = hdri;
      scene.background = hdri;
      scene.backgroundIntensity = Math.max(0.03, sun.intensity / 1.7);

      setStatus(t('photo.building'));
      await nextFrame();

      if (!pathTracer) pathTracer = new WebGLPathTracer(renderer);
      pathTracer.pausePathTracing = false;
      pathTracer.bounces = 4;
      pathTracer.transmissiveBounces = 8;
      pathTracer.minSamples = 4;
      pathTracer.renderDelay = 0;
      pathTracer.fadeDuration = 200;
      // 库在重建合并几何时不会清空旧 groups，重复进入会叠加错位
      pathTracer._generator?.geometry?.clearGroups();
      pathTracer.setScene(scene, camera);
      if (import.meta.env.DEV) window.__hourseDebug.photoTracer = pathTracer;

      restoreScene = () => revert(restore);
      active = true;
      lastStatusAt = 0;
      setStatus(t('photo.samples', { n: 0 }));
      saveBtn.disabled = false;
      closeBtn.disabled = false;
    } catch (err) {
      console.error(err);
      revert(restore);
      document.body.classList.remove('photo-mode');
      overlay.classList.add('hidden');
      toast(t('toast.photoFailed'));
    } finally {
      starting = false;
    }
  }

  function close() {
    if (!active) return;
    active = false;
    if (pathTracer) pathTracer.pausePathTracing = true;
    restoreScene?.();
    restoreScene = null;
    document.body.classList.remove('photo-mode');
    overlay.classList.add('hidden');
    setStatus('');
  }

  function update(now) {
    if (!active || !pathTracer) return;
    pathTracer.renderSample();
    if (now - lastStatusAt > 250) {
      lastStatusAt = now;
      // 分块渲染时 samples 会以 1/9 递增，展示取整避免出现小数
      setStatus(t('photo.samples', { n: Math.floor(pathTracer.samples) }));
    }
  }

  function save() {
    if (!active || !pathTracer) return;
    // 必须在同一帧内渲染后立刻读取画布，否则后缓冲已被清空
    pathTracer.renderSample();
    const url = renderer.domElement.toDataURL('image/png');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    const a = document.createElement('a');
    a.href = url;
    a.download = `hourse-raytraced-${stamp}.png`;
    a.click();
    toast(t('toast.photoSaved'));
  }

  function onResize() {
    if (!active || !pathTracer) return;
    // 画布尺寸变化会让已累积样本失效，重置并重新收敛
    pathTracer.updateCamera();
  }

  saveBtn.addEventListener('click', save);
  closeBtn.addEventListener('click', close);

  return {
    open,
    close,
    update,
    save,
    onResize,
    isActive: () => active,
  };
}
