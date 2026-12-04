import * as THREE from 'three';
import { buildApartment } from './build.js';
import { PlayerControls } from './player.js';
import { applyFurnitureTextures, applyGlossyEnv } from './furniture.js';
import { START, FLOORS, mx, mz } from './plan.js';
import { createMinimap, createRadar } from './minimap.js';
import { t, applyStatic, initLang, onLangChange } from './i18n.js';
import { bindApartment } from './style.js';
import { loadPbr } from './pbr.js';
import { loadFurnitureModels } from './models.js';
import {
  renderer, scene, camera, envTexture, loadHdri, invalidateShadows,
} from './core/scene.js';
import { createDayNight } from './core/dayNight.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { placements, loadLayout, clearFurniture, bindColliders } from './core/furnitureState.js';
import { toast } from './ui/toast.js';
import { syncPanelOverlay } from './ui/panelOverlay.js';
import { initSchemes, renderSchemes } from './ui/schemes.js';
import { initStylePanel, renderStyleControls, renderRoomOptions } from './ui/stylePanel.js';
import { initSettings, renderLangSelect } from './ui/settings.js';
import { initTouchControls } from './ui/touchControls.js';
import { initPicker, isPicking, pickAt, exitPicker, togglePicker } from './ui/picker.js';
import { createQuality } from './core/quality.js';
import { createPhotoMode } from './ui/photoMode.js';
import {
  initPlanView, togglePlan, closePlan, isPlanOpen, drawPlan, refreshPlan,
} from './ui/planView.js';
import {
  initBuildMode, isActive, toggleBuild, enterBuild, exitBuild, escapeBuild,
  rotateGhost, deleteTarget, removeUnderPointer, handleTap, pointerMove,
  renderVariantBar, renderCatalogLabels, updateBuildOverlay, beginDrag, endDrag,
  undoEdit, redoEdit, syncHistoryButtons,
} from './ui/buildMode.js';

const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false;

// ---------- 启动加载进度 ----------
// 贴图 8 组 + 扫描模型 4 件，按完成数推进；首帧渲染完成后才开放入口
const overlayEl = document.getElementById('overlay');
const bootFill = document.getElementById('boot-fill');
const bootPct = document.getElementById('boot-pct');
const BOOT_TASKS = 12;
let bootDone = 0;
let booted = false;

function bootSetPercent(pct) {
  bootFill.style.width = `${pct}%`;
  bootPct.textContent = `${pct}%`;
}

function bootTaskDone() {
  bootDone += 1;
  bootSetPercent(8 + Math.round((bootDone / BOOT_TASKS) * 82));
}

// 先应用语言，让加载文案（中/英）立刻生效
initLang();
applyStatic();
bootSetPercent(8);

await Promise.all([loadPbr(bootTaskDone), loadFurnitureModels(bootTaskDone)]);
bootSetPercent(92);
applyFurnitureTextures();

const {
  colliders, floorMeshes, wallMeshes, interactions, balcony, balconyDoor, nicheWall, updateInteractions,
  glossyMaterials, lights, vent,
} = buildApartment(scene, envTexture);
applyGlossyEnv(envTexture);
bindApartment({ floorMeshes, wallMeshes, balcony, balconyDoor, nicheWall });
bindColliders(colliders);
const interactionRoots = interactions.flatMap((it) => it.roots);

// ---------- 日夜交替 ----------

const dayNight = createDayNight({ scene, ...lights, invalidateShadows });
// 灯罩点击开关后，按当前时刻重算这盏灯的亮度
for (const it of interactions) {
  if (it.kind === 'light') it.refresh = dayNight.refresh;
}
// 拆除/装回推拉门后，门洞天光开关需要在当前时刻重算
balconyDoor.refresh = dayNight.refresh;

// ---------- 后处理 ----------

// 离屏 RT 需要显式 MSAA：renderer 的 antialias 只作用于默认帧缓冲，
// 后处理链路下墙面/吊顶交界的斜线会被放大成锯齿亮带
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  samples: 4,
}));
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));

// 窗外高光和灯罩做一层很弱的泛光：真实镜头的高光会向四周轻微溢出，
// 没有泛光时窗户/灯泡边界像贴纸一样干净
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.14, 0.5, 1.15,
);
composer.addPass(bloomPass);

// 泛光只负责窗外/灯罩高光的轻微溢出，按渲染分辨率的一半计算，
// 观感几乎无差别，却能省掉大半全屏采样（高画质 DPR2 下最明显）
function resizeBloom() {
  const pr = renderer.getPixelRatio();
  bloomPass.setSize(
    Math.round(window.innerWidth * pr * 0.5),
    Math.round(window.innerHeight * pr * 0.5),
  );
}
resizeBloom();

// 不挂 GTAO：吊顶底面与墙顶严格齐平的 90° 直角会被屏幕空间 AO 当成凹角，
// 沿墙角压出 10cm 以上的柔化暗带（直射灯光也被一并压暗），直角看起来像倒角
composer.addPass(new OutputPass());

// 轻量影调：OutputPass 之后做一次暖调、轻微反差与暗角，
// 把 ACES 直出的画面往照片观感上收一点；不影响几何与光照
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    contrast: { value: 1.055 },
    saturation: { value: 1.02 },
    vignette: { value: 0.2 },
    texel: { value: new THREE.Vector2(1 / window.innerWidth, 1 / window.innerHeight) },
    grain: { value: 0.009 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float contrast;
    uniform float saturation;
    uniform float vignette;
    uniform vec2 texel;
    uniform float grain;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = tex.rgb;
      // 轻微反锐化：实时渲染的贴图与轮廓偏软，补一点微对比让木纹/布纹更实
      vec3 blur = (
        texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb
        + texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb
        + texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb
        + texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb
      ) * 0.25;
      c += (c - blur) * 0.22;
      // 高光偏暖、暗部略压青，接近室内照片的白平衡
      c *= vec3(1.02, 1.0, 0.965);
      c = (c - 0.5) * contrast + 0.5;
      // 阴影里保留一点暖色，避免白墙阴影发灰发蓝
      c += vec3(0.012, 0.008, 0.003) * (1.0 - c);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      float d = distance(vUv, vec2(0.5));
      c *= 1.0 - vignette * smoothstep(0.32, 0.9, d);
      // 细颗粒：压掉实时渲染过干净的塑料感
      float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      c += (noise - 0.5) * grain;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), tex.a);
    }
  `,
};
const gradePass = new ShaderPass(GradeShader);
composer.addPass(gradePass);

// 离屏渲染的 MSAA 依赖驱动/浏览器支持，再补一道 FXAA 兜底：
// 墙顶与吊顶交界的斜边在低角度下会变成明显锯齿
const fxaaPass = new ShaderPass(FXAAShader);
function updateFxaaResolution() {
  const pr = renderer.getPixelRatio();
  fxaaPass.material.uniforms.resolution.value.set(
    1 / (window.innerWidth * pr),
    1 / (window.innerHeight * pr),
  );
  const texel = gradePass.material.uniforms.texel.value;
  texel.set(1 / window.innerWidth, 1 / window.innerHeight);
}
updateFxaaResolution();
composer.addPass(fxaaPass);

// ---------- 画质档位 ----------

let quality;
quality = createQuality({
  renderer, composer, sun: lights.sun, updateFxaaResolution, bloom: bloomPass, resizeBloom,
  invalidateShadows,
  windowLights: lights.windowLights,
  // 流畅档关掉窗洞补光后，用更强的环境光/半球光兜底，避免房间发暗
  onChange: (level, preset) => dayNight.setFillBoost(preset.post ? 1 : 1.45),
});

// ---------- 第一人称控制 ----------

const controls = new PlayerControls(camera, renderer.domElement, colliders, START);
// 抬高视角只用于在室内俯看户型；站在室外（含入户平台）时保留屋顶，
// 否则屋顶被隐藏后飘窗、外墙与屋顶的收口都看不到
const ceilingNodes = [];
scene.traverse((node) => {
  if (node.userData.overviewCeiling) ceilingNodes.push(node);
});
const insidePlan = (x, z) => FLOORS.some((f) => f.room !== 'porch'
  && x >= mx(f.x1) && x <= mx(f.x2) && z >= mz(f.z1) && z <= mz(f.z2));
let roofHidden = false;
function updateRoofVisibility() {
  const hide = controls.overviewActive && insidePlan(controls.pos.x, controls.pos.z);
  if (hide === roofHidden) return;
  roofHidden = hide;
  for (const node of ceilingNodes) node.visible = !hide;
  invalidateShadows();
}
controls.onOverviewChange = updateRoofVisibility;
// 开发模式下暴露相机，便于按拾取报告里的机位复现视角
if (import.meta.env.DEV) window.__hourseDebug = { controls, camera, scene, composer, renderer, dayNight, quality };

// ---------- 光线追踪照片模式 ----------

const photoMode = createPhotoMode({
  renderer, scene, camera, controls,
  sun: lights.sun, sky: lights.sky, loadHdri,
});

// ---------- HUD ----------

const body = document.body;
if (isTouch) body.classList.add('touch');
const overlay = document.getElementById('overlay');
const modeEl = document.getElementById('mode');
const statsEl = document.getElementById('stats');
const fpsEl = document.getElementById('fps');
const hintEl = document.getElementById('hint');
const barSubEl = document.querySelector('.bar-sub');
const exitBtnEl = document.getElementById('btn-exit');

// 跨模块运行时钩子：触屏复位与模式标签由各自模块回填
const ctx = { resetJoystick: () => {}, updateModeLabel: () => {} };

controls.onLockError = () => {
  hintEl.innerHTML = t('hud.hintLock');
};

const getMapState = () => ({
  x: controls.pos.x,
  z: controls.pos.z,
  yaw: controls.yaw,
  placements,
});

const minimap = createMinimap(document.getElementById('minimap-canvas'), getMapState);
const radar = createRadar(document.getElementById('radar-canvas'), getMapState);

// ---------- 视野缩放 ----------

const FOV_MIN = 28;
const FOV_MAX = 85;
let targetFov = camera.fov;
let targetOverviewDistance = 0;

renderer.domElement.addEventListener('wheel', (e) => {
  if (!overlay.classList.contains('gone')) return;
  e.preventDefault();
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
  targetFov = THREE.MathUtils.clamp(targetFov * Math.exp(delta * 0.0012), FOV_MIN, FOV_MAX);
  targetOverviewDistance = THREE.MathUtils.clamp(targetOverviewDistance + delta * 0.012, 0, 12);
  controls.setOverviewDistance(targetOverviewDistance);
}, { passive: false });

// ---------- 面板 / 设置 / 家具模式 ----------

// 高清截图：先隐藏 HUD，再在同一帧内渲染并读取画布，避免读到已清空的 WebGL 缓冲
function saveScreenshot() {
  if (body.classList.contains('shot')) return;
  body.classList.add('shot');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const prevRatio = renderer.getPixelRatio();
    const shotRatio = Math.max(prevRatio, Math.min(window.devicePixelRatio || 1, 2));
    try {
      if (shotRatio !== prevRatio) {
        renderer.setPixelRatio(shotRatio);
        renderer.setSize(window.innerWidth, window.innerHeight);
        composer.setPixelRatio(shotRatio);
        composer.setSize(window.innerWidth, window.innerHeight);
        updateFxaaResolution();
      }
      if (quality.post) composer.render();
      else renderer.render(scene, camera);
      const url = renderer.domElement.toDataURL('image/png');
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
      const a = document.createElement('a');
      a.href = url;
      a.download = `hourse-${stamp}.png`;
      a.click();
      toast(t('toast.screenshotSaved'));
    } finally {
      if (shotRatio !== prevRatio) {
        renderer.setPixelRatio(prevRatio);
        renderer.setSize(window.innerWidth, window.innerHeight);
        composer.setPixelRatio(prevRatio);
        composer.setSize(window.innerWidth, window.innerHeight);
        updateFxaaResolution();
      }
      body.classList.remove('shot');
    }
  }));
}

initSchemes();
initStylePanel();
initSettings({
  glossyMaterials,
  dayNight,
  quality,
  vent,
  lightRecords: interactions.filter((it) => it.kind === 'light'),
  onScreenshot: saveScreenshot,
  onPhotoMode: () => {
    if (isPlanOpen()) closePlan();
    if (isPicking()) exitPicker();
    if (isActive()) exitBuild();
    photoMode.open();
  },
});
initBuildMode({ controls, ctx, isTouch, floorMeshes });
initPicker({ controls, onEnter: () => { if (isActive()) exitBuild(); } });
initTouchControls({ controls, isTouch, enterBuild, rotateGhost, ctx });
initPlanView({ controls });

// ---------- 语言切换 ----------

function updateModeLabel() {
  modeEl.textContent = isActive() ? t('mode.build') : controls.locked ? t('mode.exploring') : t('mode.walkthrough');
}
ctx.updateModeLabel = updateModeLabel;

function renderLocalizedUI() {
  applyStatic();
  document.title = t('doc.title');
  renderLangSelect();
  if (isTouch) {
    hintEl.innerHTML = t('hud.hintTouch');
    barSubEl.textContent = t('build.subTouch');
    exitBtnEl.textContent = t('build.exitTouch');
  }
  renderCatalogLabels();
  renderRoomOptions();
  renderSchemes();
  renderStyleControls();
  renderVariantBar();
  updateModeLabel();
  refreshPlan();
}

onLangChange(renderLocalizedUI);

// ---------- 交互 ----------

const INTERACT_REACH = 2.6;
const raycaster = new THREE.Raycaster();

function toggleInteractive(ndcX, ndcY) {
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
  const hits = raycaster.intersectObjects(interactionRoots, true);
  let it = null;
  for (const h of hits) {
    if (h.distance > INTERACT_REACH) break;
    let node = h.object;
    while (node && !node.userData.interact) node = node.parent;
    const rec = node?.userData.interact;
    // 拆除的推拉门隐藏后仍会被射线命中，跳过已禁用的交互
    if (rec && rec.enabled !== false) { it = rec; break; }
  }
  if (!it) return false;
  it.toggle();
  if (it.kind === 'light') {
    toast(t(it.on ? 'toast.lightOn' : 'toast.lightOff'));
    return true;
  }
  const name = t(`interact.${it.kind}`);
  toast(t(it.open ? 'toast.opened' : 'toast.closed', { name }));
  return true;
}

document.getElementById('btn-start').addEventListener('click', () => {
  overlay.classList.add('gone');
  body.classList.add('started');
  if (isTouch) updateModeLabel();
  else controls.lock();
});

document.getElementById('btn-clear').addEventListener('click', () => {
  if (!placements.length) {
    toast(t('toast.noFurniture'));
    return;
  }
  clearFurniture();
  syncHistoryButtons();
  toast(t('toast.cleared'));
});

document.getElementById('btn-exit').addEventListener('click', exitBuild);

controls.onLockChange = (locked) => {
  body.classList.toggle('locked', locked);
  if (!locked && isActive()) return;
  updateModeLabel();
};

renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (isActive()) removeUnderPointer(e.clientX, e.clientY);
});

// 鼠标按下即放置；触屏用点按放置、长按移除，拖动则只转视角
let tapStart = null;
let pressTimer = 0;
let pressHandled = false;

function cancelPress() {
  clearTimeout(pressTimer);
  pressTimer = 0;
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || tapStart) return;
  tapStart = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), moved: false };
  pressHandled = false;
  if (isActive() && !isPicking() && !isTouch && beginDrag(e.clientX, e.clientY)) return;
  if (!isActive() || !isTouch) return;
  const press = tapStart;
  pressTimer = setTimeout(() => {
    if (tapStart !== press || press.moved) return;
    pressHandled = true;
    removeUnderPointer(press.x, press.y);
  }, 550);
});

window.addEventListener('pointerup', (e) => {
  if (endDrag()) {
    tapStart = null;
    cancelPress();
    return;
  }
  if (!tapStart || e.pointerId !== tapStart.id) return;
  const tap = tapStart;
  tapStart = null;
  cancelPress();
  if (tap.moved || pressHandled || performance.now() - tap.at > 500) return;
  if (isPicking()) {
    pickAt(e.clientX, e.clientY);
    return;
  }
  if (isActive()) {
    handleTap(e.clientX, e.clientY);
  } else {
    const nx = controls.locked && !isTouch ? 0 : (e.clientX / window.innerWidth) * 2 - 1;
    const ny = controls.locked && !isTouch ? 0 : -(e.clientY / window.innerHeight) * 2 + 1;
    if (!toggleInteractive(nx, ny) && !controls.locked && !isTouch) controls.lock();
  }
});

window.addEventListener('pointercancel', () => {
  endDrag();
  tapStart = null;
  cancelPress();
});

window.addEventListener('pointermove', (e) => {
  if (tapStart && e.pointerId === tapStart.id
    && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 10) {
    tapStart.moved = true;
    cancelPress();
  }
  pointerMove(e);
});

window.addEventListener('keydown', (e) => {
  if (photoMode.isActive()) {
    if (e.code === 'Escape') {
      e.preventDefault();
      photoMode.close();
    }
    return;
  }
  if (!overlay.classList.contains('gone')) return;
  if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (isPlanOpen() && e.code !== 'KeyM' && e.code !== 'Escape') return;
  if (e.code === 'KeyG') {
    if (isPicking()) exitPicker();
    toggleBuild();
    return;
  }
  if (e.code === 'KeyP') {
    togglePicker();
    return;
  }
  if (e.code === 'KeyM') {
    if (isPicking()) exitPicker();
    togglePlan();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
    e.preventDefault();
    if (e.shiftKey) redoEdit();
    else undoEdit();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyY') {
    e.preventDefault();
    redoEdit();
    return;
  }
  if (e.code === 'Escape') {
    if (isPlanOpen()) closePlan();
    else if (isPicking()) exitPicker();
    else escapeBuild();
    return;
  }
  if (!isActive()) return;
  if (e.code === 'KeyR') rotateGhost();
  if (e.code === 'Delete' || e.code === 'Backspace') deleteTarget();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  resizeBloom();
  updateFxaaResolution();
  syncPanelOverlay();
  refreshPlan();
  photoMode.onResize();
});

// ---------- 启动 ----------

renderLocalizedUI();
loadLayout();

let last = performance.now();
let statTimer = 0;
let fpsFrames = 0;
let fpsStart = performance.now();
// HUD 文本按固定间隔刷新，内容不变时不写 DOM：
// 每帧写 textContent 会触发样式重算，手机端是实打实的开销
let fpsText = '';
let statsText = '';

function loop(now) {
  requestAnimationFrame(loop);

  // FPS：1 秒窗口取平均，读数更稳，也把 DOM 写入降到 1Hz
  fpsFrames += 1;
  if (now - fpsStart >= 1000) {
    const text = t('hud.fps', { n: Math.round((fpsFrames * 1000) / (now - fpsStart)) });
    if (text !== fpsText) {
      fpsEl.textContent = text;
      fpsText = text;
    }
    fpsFrames = 0;
    fpsStart = now;
  }

  // 光追模式：保持机位完全静止，只用路径追踪器累积样本
  if (photoMode.isActive()) {
    photoMode.update(now);
    return;
  }

  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  controls.update(dt);
  updateRoofVisibility();
  updateInteractions(dt);
  dayNight.update(dt);

  if (Math.abs(targetFov - camera.fov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 14);
    camera.updateProjectionMatrix();
  }

  minimap.draw();
  radar.draw();
  drawPlan();
  updateBuildOverlay();

  statTimer += dt;
  if (statTimer > 0.5) {
    statTimer = 0;
    const text = t('hud.stats', {
      x: controls.pos.x.toFixed(1),
      z: controls.pos.z.toFixed(1),
      n: placements.length,
    });
    if (text !== statsText) {
      statsEl.textContent = text;
      statsText = text;
    }
  }

  // 按实测帧率调整渲染分辨率，在档位上限的 50%–100% 之间浮动。
  // 动态分辨率会重建画布与离屏 RT（setSize 会清空画布），必须在渲染前完成：
  // 放在渲染之后会让刚画好的这一帧被清空，表现为整屏闪一下
  quality.update(now);

  // 流畅档绕过 composer：少掉 MSAA 离屏 RT、泛光、调色与 FXAA 四趟全屏开销
  if (quality.post) composer.render();
  else renderer.render(scene, camera);

  // 首帧完成后关闭加载层，显示入口按钮
  if (!booted) {
    booted = true;
    bootSetPercent(100);
    overlayEl.classList.remove('booting');
  }
}

requestAnimationFrame(loop);
