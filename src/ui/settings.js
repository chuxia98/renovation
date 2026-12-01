import { setLang, getLang } from '../i18n.js';
import { formatHour } from '../core/dayNight.js';
import { applyGlossyEnv } from '../furniture.js';
import { scene, envTexture } from '../core/scene.js';

const ENV_KEY = 'hourse-env-v1';
const VENT_KEY = 'hourse-vent-v1';

const settingsBtn = document.getElementById('btn-settings');
const settingsPanel = document.getElementById('settings-panel');
const langSelect = document.getElementById('lang-select');
const envToggle = document.getElementById('env-toggle');
const ventToggle = document.getElementById('vent-toggle');
const daylightRange = document.getElementById('daylight-range');
const daylightTime = document.getElementById('daylight-time');
const daylightAuto = document.getElementById('daylight-auto');
const qualitySelect = document.getElementById('quality-select');
const shotBtn = document.getElementById('btn-shot');

export function initSettings({ daylightLights, glossyMaterials, dayNight, quality, vent, onScreenshot }) {
  function applyEnvLight(on) {
    // 关掉环境光只影响天空补光与反射，窗外天空保持不变
    scene.environment = on ? envTexture : null;
    for (const light of daylightLights) light.visible = on;
    for (const mat of glossyMaterials) {
      mat.envMap = on ? envTexture : null;
      mat.needsUpdate = true;
    }
    applyGlossyEnv(on ? envTexture : null);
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

  settingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    settingsPanel.classList.toggle('hidden');
  });

  envToggle.checked = localStorage.getItem(ENV_KEY) !== 'off';
  applyEnvLight(envToggle.checked);
  envToggle.addEventListener('change', () => {
    applyEnvLight(envToggle.checked);
    localStorage.setItem(ENV_KEY, envToggle.checked ? 'on' : 'off');
  });

  // 百叶风口默认关闭（关闭时洞口由墙板补实）
  ventToggle.checked = localStorage.getItem(VENT_KEY) === 'on';
  vent.set(ventToggle.checked);
  ventToggle.addEventListener('change', () => {
    vent.set(ventToggle.checked);
    localStorage.setItem(VENT_KEY, ventToggle.checked ? 'on' : 'off');
  });

  langSelect.addEventListener('change', () => setLang(langSelect.value));

  qualitySelect.value = quality.get();
  qualitySelect.addEventListener('change', () => quality.set(qualitySelect.value));
  shotBtn.addEventListener('click', onScreenshot);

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