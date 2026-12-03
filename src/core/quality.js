const STORE_KEY = 'hourse-quality-v2';

// post=false 时跳过 EffectComposer（离屏 HalfFloat RT + MSAA + 泛光 + FXAA），
// 直接渲染到默认帧缓冲，靠 renderer 自带的 MSAA 抗锯齿；手机端收益最大
export const QUALITY_PRESETS = {
  low: { dpr: 1.75, shadow: 1024, radius: 2, blurSamples: 4, post: false, bloom: false },
  medium: { dpr: 1.75, shadow: 1024, radius: 3, blurSamples: 6, post: true, bloom: true },
  high: { dpr: 2, shadow: 2048, radius: 4, blurSamples: 8, post: true, bloom: true },
};

function isTouch() {
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

function detect() {
  // 触屏设备统一落到流畅档：手机 GPU 上后处理与逐像素光源是主要瓶颈，
  // 先在流畅档保证可交互，用户仍可在设置里手动调高
  if (isTouch()) return 'low';
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory ?? 8;
  if (cores <= 4 || mem <= 4) return 'low';
  if (cores >= 8 && mem >= 8) return 'high';
  return 'medium';
}

function stored() {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

export function createQuality({
  renderer, composer, sun, updateFxaaResolution, bloom, resizeBloom, invalidateShadows,
  windowLights, onChange,
}) {
  const saved = stored();
  let level = QUALITY_PRESETS[saved] ? saved : detect();

  function apply(next) {
    const preset = QUALITY_PRESETS[next] || QUALITY_PRESETS.medium;
    level = next in QUALITY_PRESETS ? next : 'medium';
    try {
      localStorage.setItem(STORE_KEY, level);
    } catch {
      /* localStorage 不可用时静默跳过 */
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dpr));
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    resizeBloom?.();
    updateFxaaResolution();
    // 泛光与后处理绑定：低档直接跳过整条 composer 链路
    if (bloom) bloom.enabled = level !== 'low' && preset.bloom;
    // 流畅档关闭窗洞点光源（每多一盏逐像素光源手机都更吃力）
    for (const light of windowLights ?? []) light.visible = preset.post;
    onChange?.(level, preset);
    if (sun) {
      sun.shadow.mapSize.set(preset.shadow, preset.shadow);
      sun.shadow.radius = preset.radius;
      sun.shadow.blurSamples = preset.blurSamples;
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      // 阴影贴图改为手动刷新：换档后必须标脏，否则会一直复用旧尺寸的贴图
      invalidateShadows?.();
    }
  }

  apply(level);
  return {
    get: () => level,
    get post() { return QUALITY_PRESETS[level].post; },
    set: (next) => apply(next),
    apply,
  };
}
