const STORE_KEY = 'hourse-quality-v2';

// post=false 时跳过 EffectComposer（离屏 HalfFloat RT + MSAA + 泛光 + FXAA），
// 直接渲染到默认帧缓冲，靠 renderer 自带的 MSAA 抗锯齿；手机端收益最大
export const QUALITY_PRESETS = {
  // PCFSoft 的 radius 是滤波核半径；较大的旧 VSM 半径会把门影模糊穿到门外。
  low: { dpr: 1.75, shadow: 1024, radius: 1, blurSamples: 4, post: false, bloom: false },
  medium: { dpr: 1.75, shadow: 1024, radius: 1, blurSamples: 6, post: true, bloom: true },
  high: { dpr: 2, shadow: 2048, radius: 1, blurSamples: 8, post: true, bloom: true },
};

// 动态分辨率：在当前档位 DPR 上限的 50%–100% 之间浮动，按实测帧率自动升降。
// 掉帧立刻降，帧率达标并稳定一段时间后才小步升，避免在临界点来回抖
const DRS = {
  min: 0.5,
  targetFps: 60,
  downFps: 54,
  upFps: 58,
  downStep: 0.1,
  upStep: 0.1,
  windowMs: 500,
  upHoldMs: 1500,
  // 首帧要编译着色器与上传贴图，这段掉帧不代表性能不足
  warmupMs: 1500,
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

  let scale = 1;
  let frames = 0;
  let windowStart = 0;
  let upSince = 0;
  let warmupUntil = 0;

  function presetOf() {
    return QUALITY_PRESETS[level];
  }

  // 实际像素比 = min(设备 DPR, 档位上限) × 动态缩放系数
  function ratio() {
    return Math.min(window.devicePixelRatio || 1, presetOf().dpr) * scale;
  }

  function applyResolution() {
    const pr = ratio();
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    // composer 只在 setPixelRatio()/reset() 时同步像素比，仅调整 renderer 会让
    // 离屏 RT 停在旧分辨率，画面被拉伸，档位与动态分辨率都不生效
    composer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    resizeBloom?.();
    updateFxaaResolution();
  }

  function resetProbe() {
    frames = 0;
    windowStart = 0;
    upSince = 0;
    warmupUntil = performance.now() + DRS.warmupMs;
  }

  function apply(next) {
    const preset = QUALITY_PRESETS[next] || QUALITY_PRESETS.medium;
    level = next in QUALITY_PRESETS ? next : 'medium';
    try {
      localStorage.setItem(STORE_KEY, level);
    } catch {
      /* localStorage 不可用时静默跳过 */
    }
    // 换档后先以新档位的满分辨率为起点，再交给动态分辨率收敛
    scale = 1;
    resetProbe();
    applyResolution();
    // 泛光与后处理绑定：低档直接跳过整条 composer 链路
    if (bloom) bloom.enabled = level !== 'low' && preset.bloom;
    // 各画质档位统一应用窗洞补光可见性（当前没有无阴影窗洞补光）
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

  // 每帧调用：0.5s 窗口统计一次帧率，据此调整缩放系数
  function update(now) {
    const t = Number.isFinite(now) ? now : performance.now();
    if (t < warmupUntil) return;
    if (!windowStart) windowStart = t;
    frames += 1;
    const elapsed = t - windowStart;
    if (elapsed < DRS.windowMs) return;
    // 标签页切后台、断点或长时间卡顿时帧数会被严重低估，直接丢弃这个窗口
    if (elapsed > DRS.windowMs * 4) {
      frames = 0;
      windowStart = t;
      return;
    }

    const fps = (frames * 1000) / elapsed;
    frames = 0;
    windowStart = t;

    if (fps < DRS.downFps) {
      upSince = 0;
      if (scale > DRS.min) {
        scale = Math.max(DRS.min, +(scale - DRS.downStep).toFixed(3));
        applyResolution();
      }
      return;
    }
    if (fps >= DRS.upFps && scale < 1) {
      if (!upSince) upSince = t;
      else if (t - upSince >= DRS.upHoldMs) {
        scale = Math.min(1, +(scale + DRS.upStep).toFixed(3));
        upSince = 0;
        applyResolution();
      }
      return;
    }
    upSince = 0;
  }

  apply(level);
  return {
    get: () => level,
    get post() { return QUALITY_PRESETS[level].post; },
    get scale() { return scale; },
    update,
    set: (next) => apply(next),
    apply,
  };
}
