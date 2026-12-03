const STORE_KEY = 'hourse-quality-v1';

export const QUALITY_PRESETS = {
  low: { dpr: 1, shadow: 512, radius: 2, blurSamples: 4 },
  medium: { dpr: 1.5, shadow: 1024, radius: 3, blurSamples: 6 },
  high: { dpr: 2, shadow: 2048, radius: 4, blurSamples: 8 },
};

function detect() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory ?? 8;
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  if (cores <= 4 || mem <= 4) return 'low';
  if (!touch && cores >= 8 && mem >= 8) return 'high';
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
    // 流畅档关掉泛光，省一半全屏采样
    if (bloom) bloom.enabled = level !== 'low';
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
    set: (next) => apply(next),
    apply,
  };
}
