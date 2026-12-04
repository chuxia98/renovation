import { setLang, getLang, t } from '../i18n.js';
import { formatHour } from '../core/dayNight.js';
import { applyGlossyEnv } from '../furniture.js';
import { scene, envTexture, loadHdri } from '../core/scene.js';
import { TV_DEFAULT_URL, onTvError, setTvEnabled, setTvMuted, setTvUrl } from '../core/tvPlayer.js';
import { toast } from './toast.js';

const ENV_KEY = 'hourse-env-v1';
const HDRI_KEY = 'hourse-hdri-v1';
const VENT_KEY = 'hourse-vent-v1';
const TV_KEY = 'hourse-tv-v1';

const settingsBtn = document.getElementById('btn-settings');
const settingsPanel = document.getElementById('settings-panel');
const langSelect = document.getElementById('lang-select');
const envToggle = document.getElementById('env-toggle');
const hdriToggle = document.getElementById('hdri-toggle');
const envStatus = document.getElementById('env-status');
const hdriStatus = document.getElementById('hdri-status');
const ventToggle = document.getElementById('vent-toggle');
const tvSettings = document.getElementById('tv-settings');
const tvToggle = document.getElementById('tv-toggle');
const tvSoundToggle = document.getElementById('tv-sound-toggle');
const tvUrl = document.getElementById('tv-url');
const daylightRange = document.getElementById('daylight-range');
const daylightTime = document.getElementById('daylight-time');
const daylightAuto = document.getElementById('daylight-auto');
const qualitySelect = document.getElementById('quality-select');
const shotBtn = document.getElementById('btn-shot');
const photoBtn = document.getElementById('btn-photo');
const lightsAllOn = document.getElementById('lights-all-on');
const lightsAllOff = document.getElementById('lights-all-off');
const lightRoomToggles = [...document.querySelectorAll('.light-room')];
const tabButtons = [...document.querySelectorAll('.settings-tab')];
const tabPanes = [...document.querySelectorAll('.settings-pane')];

export function initSettings({
  glossyMaterials, dayNight, quality, vent, lightRecords = [], onScreenshot, onPhotoMode,
}) {
  function applyEnvLight(on) {
    // 关掉环境光只影响天空补光与反射，窗外天空保持不变
    // HDR 默认未下载，只有开关开启并加载完成后才有可用的环境贴图
    const tex = on && hdriToggle.checked ? envTexture : null;
    scene.environment = tex;
    for (const mat of glossyMaterials) {
      mat.envMap = tex;
      mat.needsUpdate = true;
    }
    applyGlossyEnv(tex);
  }

  // HDRI 解码、PMREM 预过滤和材质着色器重编译都在主线程上跑，
  // 首次切换会卡住一两秒；先让浏览器画出一帧 loading 再开始干活
  const waitPaint = () => new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });

  // 本地加载很快时 spinner 只闪一帧，突兀且看不清；
  // 保证至少展示 MIN_BUSY_MS，收尾交给 CSS 淡出
  const MIN_BUSY_MS = 420;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function setBusy(status, toggle, busy) {
    toggle.disabled = busy;
    // loading 直接顶替开关的位置，避免提示和开关同时挤在行内
    toggle.classList.toggle('is-loading', busy);
    status.classList.toggle('is-busy', busy);
    status.setAttribute('aria-hidden', busy ? 'false' : 'true');
  }

  async function waitBusyMin(startedAt) {
    const left = MIN_BUSY_MS - (performance.now() - startedAt);
    if (left > 0) await sleep(left);
  }

  // envMap 变化导致的重编译发生在标记 needsUpdate 之后的渲染帧里，
  // 多等两帧再收起 loading，避免 spinner 早于卡顿消失
  async function applyEnvLightWithFeedback(on) {
    const startedAt = performance.now();
    setBusy(envStatus, envToggle, true);
    await waitPaint();
    applyEnvLight(on);
    await waitPaint();
    await waitPaint();
    await waitBusyMin(startedAt);
    setBusy(envStatus, envToggle, false);
  }

  function syncDaylight(hour = dayNight.hour) {
    daylightRange.value = hour;
    daylightTime.textContent = formatHour(hour);
  }

  dayNight.onChange((hour) => syncDaylight(hour));
  syncDaylight();
  daylightAuto.checked = dayNight.auto;

  daylightRange.addEventListener('input', () => dayNight.setHour(parseFloat(daylightRange.value)));
  daylightAuto.addEventListener('change', () => dayNight.setAuto(daylightAuto.checked));

  // 吸顶灯控制：记录来自 build.js 的灯罩交互对象（含 room / on / setOn）
  function syncLightToggles() {
    for (const input of lightRoomToggles) {
      input.checked = lightRecords.some((rec) => rec.room === input.dataset.room && rec.on);
    }
  }
  function setLights(list, on) {
    for (const rec of list) rec.setOn(on);
    syncLightToggles();
  }
  lightsAllOn.addEventListener('click', () => setLights(lightRecords, true));
  lightsAllOff.addEventListener('click', () => setLights(lightRecords, false));
  for (const input of lightRoomToggles) {
    input.addEventListener('change', () => {
      setLights(lightRecords.filter((rec) => rec.room === input.dataset.room), input.checked);
    });
  }
  syncLightToggles();

  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    settingsPanel.classList.toggle('hidden');
    // 灯罩也能单独开关，打开面板时以实际灯状态为准刷新开关
    if (!settingsPanel.classList.contains('hidden')) syncLightToggles();
  });

  // 分类页：常规 / 灯光 / 显示，避免所有设置一次性铺满面板
  function selectTab(name) {
    for (const btn of tabButtons) {
      const active = btn.dataset.tab === name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const pane of tabPanes) {
      pane.classList.toggle('hidden', pane.dataset.pane !== name);
    }
  }
  for (const btn of tabButtons) btn.addEventListener('click', () => selectTab(btn.dataset.tab));
  selectTab(tabButtons[0]?.dataset.tab);

  envToggle.checked = localStorage.getItem(ENV_KEY) !== 'off';
  envToggle.addEventListener('change', () => {
    localStorage.setItem(ENV_KEY, envToggle.checked ? 'on' : 'off');
    applyEnvLightWithFeedback(envToggle.checked);
  });

  // HDR 环境贴图默认关闭：只有开启时才按需下载 2.1MB 的 HDRI
  hdriToggle.checked = localStorage.getItem(HDRI_KEY) === 'on';
  async function syncHdri(download) {
    const startedAt = performance.now();
    setBusy(hdriStatus, hdriToggle, true);
    await waitPaint();
    try {
      if (download && !envTexture) {
        await loadHdri();
      }
      applyEnvLight(envToggle.checked);
      // 材质重编译发生在接下来的渲染帧，等它跑完再收起 loading
      await waitPaint();
      await waitPaint();
    } catch {
      hdriToggle.checked = false;
      localStorage.setItem(HDRI_KEY, 'off');
      toast(t('settings.hdriFailed'));
    } finally {
      await waitBusyMin(startedAt);
      setBusy(hdriStatus, hdriToggle, false);
    }
  }
  hdriToggle.addEventListener('change', () => {
    localStorage.setItem(HDRI_KEY, hdriToggle.checked ? 'on' : 'off');
    syncHdri(hdriToggle.checked);
  });
  // 上次开启过的用户刷新后自动下载；默认关闭时不发起任何请求
  if (hdriToggle.checked) syncHdri(true);
  else applyEnvLight(envToggle.checked);

  // 百叶风口默认关闭（关闭时洞口由墙板补实）
  ventToggle.checked = localStorage.getItem(VENT_KEY) === 'on';
  vent.set(ventToggle.checked);
  ventToggle.addEventListener('change', () => {
    vent.set(ventToggle.checked);
    localStorage.setItem(VENT_KEY, ventToggle.checked ? 'on' : 'off');
  });

  // 电视直播默认关闭，打开后才按需加载 hls.js 并播放
  // GitHub Pages 部署不依赖服务器配置文件，直接显示入口；
  // 云服务器仍由 <meta name="hourse-config"> 指向的配置文件决定：
  // 只有显式写入 "tv": true 才显示；"tvUrl" 为默认视频地址（HLS 或 mp4）。
  // 文件缺失、跨域失败或格式错误时，GitHub Pages 保持显示，其余环境隐藏
  const isGithubPages = /(^|\.)github\.io$/i.test(location.hostname);
  async function initTv() {
    let visible = isGithubPages;
    let defaultStream = TV_DEFAULT_URL;
    try {
      const meta = document.querySelector('meta[name="hourse-config"]');
      const raw = meta?.content?.trim() || `${import.meta.env.BASE_URL}config.json`;
      const endpoint = new URL(raw, document.baseURI).href;
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (res.ok) {
        const config = await res.json();
        visible = visible || config?.tv === true;
        if (typeof config?.tvUrl === 'string' && config.tvUrl.trim()) defaultStream = config.tvUrl.trim();
      }
    } catch {
      /* 配置读不到时保持当前可见性 */
    }
    if (!visible) {
      tvSettings.classList.add('hidden');
      return;
    }

    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(TV_KEY) || 'null');
    } catch {
      /* 存档损坏时回落默认值 */
    }
    // 只有用户手动改过地址才覆盖配置里的默认值
    let overrideUrl = typeof saved?.url === 'string' && saved.url.trim() ? saved.url.trim() : '';
    tvToggle.checked = saved?.on === true;
    // 声音默认关闭，只认显式的 sound: true
    tvSoundToggle.checked = saved?.sound === true;
    tvUrl.value = overrideUrl || defaultStream;
    onTvError(() => toast(t('toast.tvFailed')));
    function saveTvState() {
      const state = { on: tvToggle.checked };
      if (overrideUrl) state.url = overrideUrl;
      if (tvSoundToggle.checked) state.sound = true;
      try {
        localStorage.setItem(TV_KEY, JSON.stringify(state));
      } catch {
        /* localStorage 不可用时静默跳过 */
      }
    }
    setTvMuted(!tvSoundToggle.checked);
    setTvUrl(tvUrl.value);
    if (tvToggle.checked) setTvEnabled(true);
    tvToggle.addEventListener('change', () => {
      setTvEnabled(tvToggle.checked);
      saveTvState();
    });
    tvSoundToggle.addEventListener('change', () => {
      setTvMuted(!tvSoundToggle.checked);
      saveTvState();
    });
    tvUrl.addEventListener('change', () => {
      const value = tvUrl.value.trim();
      overrideUrl = value && value !== defaultStream ? value : '';
      tvUrl.value = overrideUrl || defaultStream;
      setTvUrl(tvUrl.value);
      saveTvState();
    });
  }
  initTv();

  langSelect.addEventListener('change', () => setLang(langSelect.value));

  qualitySelect.value = quality.get();
  qualitySelect.addEventListener('change', () => quality.set(qualitySelect.value));
  shotBtn.addEventListener('click', onScreenshot);
  photoBtn.addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
    onPhotoMode();
  });

  document.addEventListener('pointerdown', (e) => {
    if (settingsPanel.classList.contains('hidden')) return;
    if (e.target.closest('#settings')) return;
    settingsPanel.classList.add('hidden');
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || settingsPanel.classList.contains('hidden')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    settingsPanel.classList.add('hidden');
  }, { capture: true });
}

export function renderLangSelect() {
  langSelect.value = getLang();
}