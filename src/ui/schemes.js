import { t } from '../i18n.js';
import { catalogItem } from '../furniture.js';
import { defaultStyle, getStyleSnapshot, setStyleSnapshot } from '../style.js';
import {
  STORE_KEY, snapshot, applyLayout, saveLayout, placements, LAYOUT_PRESETS, recordHistory,
} from '../core/furnitureState.js';
import { toast } from './toast.js';
import { syncPanelOverlay } from './panelOverlay.js';
import { renderStyleControls } from './stylePanel.js';

const SCHEMES_KEY = 'hourse-layout-schemes-v1';

const schemePanel = document.getElementById('scheme-panel');
const schemeNameEl = document.getElementById('scheme-name');
const schemeListEl = document.getElementById('scheme-list');
const stylePanel = document.getElementById('style-panel');
const buildbar = document.getElementById('buildbar');

let schemes = [];

// 示例软装：同一套户型，用不同家具与硬装组合成当季流行风格
const BASE_ITEMS = [
  { t: 'rug', v: '', x: 7.3, z: 7.2, r: 0 },
  { t: 'sofa', v: 'corner', x: 6.5, z: 7.35, r: 90 },
  { t: 'coffee', v: 'round', x: 7.55, z: 7.2, r: 0 },
  { t: 'armchair', v: 'shell', x: 7.45, z: 5.85, r: 0 },
  { t: 'tv', v: 'long', x: 8.85, z: 7.2, r: 270 },
  { t: 'plant', v: '', x: 8.85, z: 8.9, r: 0 },
  { t: 'lamp', v: '', x: 5.75, z: 8.75, r: 0 },
  { t: 'dining', v: 'round', x: 7.3, z: 4.35, r: 0 },
  { t: 'chair', v: 'fabric', x: 6.4, z: 4.35, r: 90 },
  { t: 'chair', v: 'fabric', x: 8.2, z: 4.35, r: 270 },
  { t: 'chair', v: 'fabric', x: 7.3, z: 3.65, r: 0 },
  { t: 'chair', v: 'fabric', x: 7.3, z: 5.05, r: 180 },
  { t: 'counter', v: '', x: 6.1, z: 0.55, r: 0 },
  { t: 'fridge', v: '', x: 7.25, z: 0.6, r: 0 },
  // 主卧：床头靠西墙，床尾朝东；衣柜移到东墙，避开南侧飘窗
  { t: 'bed', v: 'upholstered', x: 2.65, z: 9.3, r: 90 },
  { t: 'nightstand', v: 'drawer', x: 1.82, z: 8.12, r: 90 },
  { t: 'nightstand', v: 'round', x: 1.82, z: 10.48, r: 90 },
  { t: 'wardrobe', v: 'slat', x: 4.87, z: 9.3, r: 270 },
];

const swap = (type, variant, items = BASE_ITEMS) =>
  items.map((it) => (it.t === type ? { ...it, v: variant } : { ...it }));

// 整屋方案：原木奶油三居，含玄关/厨房/卫生间/走廊/客餐厅/阳台/三间卧室
const FULL_ITEMS = [
  // 玄关
  { t: 'shelf', v: 'cabinet', x: 9.06, z: 2.0, r: 270 },
  // 厨房
  { t: 'counter', v: '', x: 6.32, z: 0.53, r: 0 },
  { t: 'fridge', v: '', x: 7.30, z: 1.55, r: 270 },
  // 卫生间
  { t: 'shower', v: '', x: 4.70, z: 2.50, r: 0 },
  { t: 'toilet', v: 'standard', x: 4.81, z: 3.20, r: 270 },
  // 走廊洗手区
  { t: 'washbasin', v: '', x: 4.90, z: 4.10, r: 270 },
  // 餐厅
  { t: 'dining', v: 'round', x: 7.3, z: 4.3, r: 0 },
  { t: 'chair', v: 'fabric', x: 6.35, z: 4.3, r: 90 },
  { t: 'chair', v: 'fabric', x: 8.25, z: 4.3, r: 270 },
  { t: 'chair', v: 'fabric', x: 7.3, z: 3.42, r: 0 },
  { t: 'chair', v: 'fabric', x: 7.3, z: 5.18, r: 180 },
  { t: 'shelf', v: 'cabinet', x: 9.06, z: 3.4, r: 270 },
  // 客厅
  { t: 'sofa', v: 'straight', x: 5.89, z: 7.5, r: 90 },
  { t: 'coffee', v: 'round', x: 7.0, z: 7.5, r: 0 },
  { t: 'rug', v: '', x: 7.0, z: 7.4, r: 0 },
  { t: 'tv', v: 'long', x: 9.0, z: 7.5, r: 270 },
  { t: 'armchair', v: 'shell', x: 7.55, z: 6.0, r: 0 },
  { t: 'lamp', v: '', x: 6.0, z: 8.9, r: 0 },
  { t: 'plant', v: '', x: 8.9, z: 5.0, r: 0 },
  // 阳台
  { t: 'armchair', v: 'rattan', x: 6.3, z: 10.4, r: 90 },
  { t: 'coffee', v: 'round', x: 7.5, z: 10.4, r: 0 },
  { t: 'plant', v: '', x: 8.9, z: 10.8, r: 0 },
  // 主卧
  { t: 'bed', v: 'upholstered', x: 2.64, z: 9.2, r: 90 },
  { t: 'nightstand', v: 'drawer', x: 1.83, z: 8.05, r: 90 },
  { t: 'nightstand', v: 'drawer', x: 1.83, z: 10.35, r: 90 },
  { t: 'wardrobe', v: 'slat', x: 4.87, z: 9.0, r: 270 },
  { t: 'plant', v: '', x: 4.55, z: 10.55, r: 0 },
  { t: 'shelf', v: 'cabinet', x: 3.58, z: 6.9, r: 270 },
  // 北次卧
  { t: 'singlebed', v: 'wood', x: 0.82, z: 3.04, r: 0 },
  { t: 'desk', v: 'legs', x: 2.2, z: 2.36, r: 0 },
  { t: 'chair', v: 'wood', x: 2.2, z: 3.1, r: 180 },
  { t: 'shelf', v: 'open', x: 1.9, z: 4.398, r: 180 },
  // 南次卧
  { t: 'singlebed', v: 'wood', x: 0.82, z: 5.723, r: 0 },
  { t: 'wardrobe', v: 'flat', x: 1.02, z: 7.197, r: 0 },
  { t: 'desk', v: 'legs', x: 2.968, z: 6.2, r: 270 },
  { t: 'chair', v: 'wood', x: 2.25, z: 6.2, r: 90 },
];

// 视频同款：亮面白砖通铺、纯白墙面、橄榄绿三人位，客餐厅保持空旷
const VIDEO_ITEMS = [
  // 玄关
  { t: 'shelf', v: 'cabinet', x: 9.06, z: 2.0, r: 270 },
  // 厨房
  { t: 'counter', v: '', x: 6.32, z: 0.53, r: 0 },
  { t: 'fridge', v: '', x: 7.30, z: 1.55, r: 270 },
  // 卫生间
  { t: 'shower', v: '', x: 4.70, z: 2.50, r: 0 },
  { t: 'toilet', v: 'standard', x: 4.81, z: 3.20, r: 270 },
  // 走廊洗手区
  { t: 'washbasin', v: '', x: 4.90, z: 4.10, r: 270 },
  // 餐厅：白岩板长桌 + 浅色软包餐椅
  { t: 'dining', v: 'white', x: 7.3, z: 4.7, r: 0 },
  { t: 'chair', v: 'fabric', x: 6.35, z: 4.7, r: 90 },
  { t: 'chair', v: 'fabric', x: 8.25, z: 4.7, r: 270 },
  { t: 'chair', v: 'fabric', x: 7.3, z: 3.82, r: 0 },
  { t: 'chair', v: 'fabric', x: 7.3, z: 5.58, r: 180 },
  { t: 'shelf', v: 'cabinet', x: 9.06, z: 3.4, r: 270 },
  // 客厅：橄榄绿三人位 + 白色悬浮电视柜，不铺地毯、不放茶几
  { t: 'sofa', v: 'wide', x: 5.89, z: 7.5, r: 90 },
  { t: 'tv', v: 'storage', x: 9.0, z: 7.5, r: 270 },
  { t: 'plant', v: '', x: 8.95, z: 8.75, r: 0 },
  // 阳台
  { t: 'plant', v: '', x: 8.9, z: 10.8, r: 0 },
  // 主卧
  { t: 'bed', v: 'upholstered', x: 2.64, z: 9.2, r: 90 },
  { t: 'nightstand', v: 'drawer', x: 1.83, z: 8.05, r: 90 },
  { t: 'nightstand', v: 'drawer', x: 1.83, z: 10.35, r: 90 },
  { t: 'wardrobe', v: 'slat', x: 4.87, z: 9.0, r: 270 },
  { t: 'plant', v: '', x: 4.55, z: 10.55, r: 0 },
  { t: 'shelf', v: 'cabinet', x: 3.58, z: 6.9, r: 270 },
  // 北次卧
  { t: 'singlebed', v: 'wood', x: 0.82, z: 3.04, r: 0 },
  { t: 'desk', v: 'legs', x: 2.2, z: 2.36, r: 0 },
  { t: 'chair', v: 'wood', x: 2.2, z: 3.1, r: 180 },
  { t: 'shelf', v: 'open', x: 1.9, z: 4.398, r: 180 },
  // 南次卧
  { t: 'singlebed', v: 'wood', x: 0.82, z: 5.723, r: 0 },
  { t: 'wardrobe', v: 'flat', x: 1.02, z: 7.197, r: 0 },
  { t: 'desk', v: 'legs', x: 2.968, z: 6.2, r: 270 },
  { t: 'chair', v: 'wood', x: 2.25, z: 6.2, r: 90 },
];

// 硬装主题：木地板 + 墙面 + 砖石规格 + 阳台围护
function themeStyle(opt) {
  const s = defaultStyle();
  s.floorLay.mode = 'room';
  const paint = (id, color) => { s[id].wall = { finish: opt.finish ?? 'paint', color }; };
  for (const id of ['master', 'bedUpper', 'bedLower', 'living', 'entry']) {
    s[id].floor = { kind: 'wood', color: opt.wood, size: opt.woodSize ?? 0.2 };
    paint(id, opt.wall);
  }
  s.corridor.floor = { kind: 'tile', color: opt.corridor ?? '#c8c4bd', w: 0.6, d: 0.6 };
  paint('corridor', opt.wall);
  paint('porch', opt.wall);
  for (const [id, conf] of Object.entries(opt.rooms ?? {})) {
    if (conf.floor) s[id].floor = { ...s[id].floor, ...conf.floor };
    if (conf.wall) paint(id, conf.wall);
  }
  s.balcony.enclosure = opt.glass === false ? 'solid' : 'glass';
  s.balcony.door = true;
  s.sliderOpening = opt.opening ?? 0;
  s.livingIncludesBalcony = true;
  s.nicheWall = { semi: !opt.nicheFull, height: opt.nicheHeight ?? 1.3 };
  return s;
}

// 视频硬装：客餐厨走廊通铺 750×1500 亮面白砖，卧室浅木地板，墙面纯白
function videoStyle() {
  const s = defaultStyle();
  s.floorLay.mode = 'room';
  const tile = { kind: 'tile', color: '#f0efeb', w: 0.75, d: 1.5, gloss: 1 };
  const wall = '#f7f6f3';
  for (const id of ['living', 'entry', 'corridor', 'kitchen']) {
    s[id].floor = { ...tile };
    s[id].wall = { finish: 'paint', color: wall };
  }
  s.porch.floor = { ...tile };
  s.porch.wall = { finish: 'paint', color: wall };
  s.bath.floor = { kind: 'tile', color: '#f1f0ec', w: 0.4, d: 0.4, gloss: 0.35 };
  s.bath.wall = { finish: 'paint', color: wall };
  s.balcony.floor = { kind: 'tile', color: '#f0efeb', w: 0.75, d: 1.5, gloss: 0.7 };
  s.balcony.wall = { finish: 'paint', color: wall };
  s.balcony.enclosure = 'glass';
  s.balcony.door = false;
  for (const id of ['master', 'bedUpper', 'bedLower']) {
    s[id].floor = { kind: 'wood', color: '#c9b394', size: 0.18 };
    s[id].wall = { finish: 'paint', color: '#f5f3ee' };
  }
  s.sliderOpening = 1;
  s.livingIncludesBalcony = true;
  s.nicheWall = { semi: true, height: 1.3 };
  return s;
}

const STYLE_SCHEMES = [
  {
    id: 'theme-video',
    nameKey: 'scheme.themeVideo',
    items: VIDEO_ITEMS,
    style: videoStyle(),
  },
  {
    id: 'theme-full-oak',
    nameKey: 'scheme.themeFullOak',
    items: FULL_ITEMS,
    style: themeStyle({
      wood: '#b08a62', wall: '#efeae2', finish: 'paint', woodSize: 0.18,
      rooms: {
        bath: { floor: { kind: 'tile', color: '#dfd9ce', w: 0.4, d: 0.4 }, wall: '#e9e4da' },
        kitchen: { floor: { kind: 'tile', color: '#d9cdb9', w: 0.6, d: 0.6 }, wall: '#efeae2' },
        balcony: { floor: { kind: 'tile', color: '#c8c4bd', w: 0.4, d: 0.4 }, wall: '#e9e4da' },
        porch: { floor: { kind: 'stone', color: '#a9a49b', w: 0.8, d: 0.8 } },
      },
    }),
  },
  {
    id: 'theme-cream',
    nameKey: 'scheme.themeCream',
    items: swap('dining', 'pedestal'),
    style: themeStyle({
      wood: '#b08a62', wall: '#efeae2', finish: 'paint', woodSize: 0.18,
      rooms: {
        bath: { floor: { kind: 'tile', color: '#dfd9ce', w: 0.4, d: 0.4 }, wall: '#e9e4da' },
        kitchen: { floor: { kind: 'tile', color: '#d9cdb9', w: 0.6, d: 0.6 }, wall: '#efeae2' },
        balcony: { floor: { kind: 'tile', color: '#c8c4bd', w: 0.4, d: 0.4 }, wall: '#e9e4da' },
      },
    }),
  },
  {
    id: 'theme-japandi',
    nameKey: 'scheme.themeJapandi',
    items: swap('chair', 'rattan', swap('dining', 'oval', swap('armchair', 'shell'))),
    style: themeStyle({
      wood: '#9c7b57', wall: '#e3ddd1', finish: 'paint', woodSize: 0.15,
      rooms: {
        bath: { floor: { kind: 'tile', color: '#b8b3a8', w: 0.4, d: 0.4 }, wall: '#d8d2c6' },
        kitchen: { floor: { kind: 'tile', color: '#c8c4bd', w: 0.6, d: 0.6 }, wall: '#ddd7ca' },
        balcony: { floor: { kind: 'tile', color: '#9a9388', w: 0.4, d: 0.4 }, wall: '#d8d2c6' },
      },
    }),
  },
  {
    id: 'theme-luxe',
    nameKey: 'scheme.themeLuxe',
    items: swap('bed', 'floating', swap('wardrobe', 'glass', swap('armchair', 'lounge'))),
    style: themeStyle({
      wood: '#5f4632', wall: '#d8d2c6', finish: 'paint', woodSize: 0.2,
      rooms: {
        bath: { floor: { kind: 'tile', color: '#6f6d68', w: 0.6, d: 0.6 }, wall: '#c2bdb4' },
        kitchen: { floor: { kind: 'tile', color: '#8f8d88', w: 0.8, d: 0.8 }, wall: '#d8d2c6' },
        balcony: { floor: { kind: 'tile', color: '#8f8d88', w: 0.6, d: 0.6 }, wall: '#c2bdb4' },
        porch: { floor: { kind: 'stone', color: '#6f6a62', w: 0.8, d: 0.8 } },
      },
      opening: 0.55,
    }),
  },
  {
    id: 'theme-midcentury',
    nameKey: 'scheme.themeMidcentury',
    items: swap('chair', 'wood', swap('dining', 'oval', swap('armchair', 'lounge'))),
    style: themeStyle({
      wood: '#8c6b4b', wall: '#c3cbb8', finish: 'paint', woodSize: 0.12,
      rooms: {
        living: { wall: '#c9a693' },
        bath: { floor: { kind: 'tile', color: '#c8c4bd', w: 0.4, d: 0.4 }, wall: '#d7b8a5' },
        kitchen: { floor: { kind: 'tile', color: '#d9cdb9', w: 0.6, d: 0.6 }, wall: '#c3cbb8' },
        balcony: { floor: { kind: 'tile', color: '#c8c4bd', w: 0.4, d: 0.4 }, wall: '#a9a49b' },
      },
      glass: false,
    }),
  },
  {
    id: 'theme-italian',
    nameKey: 'scheme.themeItalian',
    items: swap('dining', 'rect', swap('coffee', 'rect', swap('chair', 'wood', swap('armchair', 'shell', swap('wardrobe', 'flat'))))),
    style: themeStyle({
      wood: '#8a6d4f', wall: '#f5f0e6', finish: 'paint', woodSize: 0.2,
      rooms: {
        bath: { floor: { kind: 'stone', color: '#a9a49b', w: 0.8, d: 0.8 }, wall: '#e7e1d6' },
        kitchen: { floor: { kind: 'tile', color: '#a9a49b', w: 0.8, d: 0.8 }, wall: '#f5f0e6' },
        balcony: { floor: { kind: 'stone', color: '#8f8a82', w: 0.8, d: 0.8 }, wall: '#e7e1d6' },
        porch: { floor: { kind: 'stone', color: '#8f8a82', w: 0.8, d: 0.8 } },
      },
    }),
  },
];

const BUILTINS = [
  { id: 'preset-empty', nameKey: 'scheme.presetEmpty', items: LAYOUT_PRESETS.empty },
  { id: 'preset-sanitary', nameKey: 'scheme.presetSanitary', items: LAYOUT_PRESETS.sanitary },
  ...STYLE_SCHEMES.map((s) => ({ ...s, kind: 'style' })),
];

function readSchemes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SCHEMES_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSchemes(list) {
  try {
    localStorage.setItem(SCHEMES_KEY, JSON.stringify(list));
  } catch {
    /* localStorage 不可用时静默跳过 */
  }
}

// 旧版本只有一份自动保存的布局：升级时收为「原布置」方案，场景默认改为空
function migrateLegacyLayout() {
  try {
    if (localStorage.getItem(SCHEMES_KEY) !== null) return;
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || !data.length) return;
    const items = data.filter((p) => catalogItem(p.t));
    if (!items.length) return;
    const at = Date.now();
    writeSchemes([{ id: at, name: t('scheme.original'), at, items }]);
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* 数据损坏时按空场景启动 */
  }
}

function formatStamp(at) {
  const d = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function schemeRow(s, builtin) {
  const row = document.createElement('div');
  row.className = 'scheme-item';

  const info = document.createElement('div');
  info.className = 'scheme-info';
  const name = document.createElement('div');
  name.className = 'scheme-name';
  name.textContent = builtin ? t(s.nameKey) : s.name;
  const meta = document.createElement('div');
  meta.className = 'scheme-meta';
  meta.textContent = builtin
    ? t(s.kind === 'style' ? 'scheme.styleMeta' : 'scheme.builtinMeta', { n: s.items.length })
    : t('scheme.meta', { n: s.items.length, at: formatStamp(s.at) });
  info.append(name, meta);

  const loadBtn = document.createElement('button');
  loadBtn.type = 'button';
  loadBtn.textContent = t('scheme.load');
  loadBtn.addEventListener('click', () => loadScheme(s.id));
  row.append(info, loadBtn);

  if (!builtin) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = t('scheme.delete');
    delBtn.addEventListener('click', () => deleteScheme(s.id));
    row.append(delBtn);
  }
  return row;
}

export function renderSchemes() {
  schemeListEl.textContent = '';
  for (const s of BUILTINS) schemeListEl.appendChild(schemeRow(s, true));
  if (!schemes.length) {
    const empty = document.createElement('div');
    empty.className = 'scheme-empty';
    empty.textContent = t('scheme.empty');
    schemeListEl.appendChild(empty);
    return;
  }
  for (const s of schemes.slice().sort((a, b) => b.at - a.at)) {
    schemeListEl.appendChild(schemeRow(s, false));
  }
}

function saveScheme() {
  let name = schemeNameEl.value.trim();
  if (!name) {
    let n = 1;
    while (schemes.some((s) => s.name === t('scheme.defaultName', { n }))) n += 1;
    name = t('scheme.defaultName', { n });
  }
  const items = snapshot();
  const styleSnap = getStyleSnapshot();
  const existing = schemes.find((s) => s.name === name);
  if (existing) {
    existing.items = items;
    existing.style = styleSnap;
    existing.at = Date.now();
    toast(t('toast.updatedScheme', { name, n: items.length }));
  } else {
    const at = Date.now();
    schemes.push({ id: at, name, at, items, style: styleSnap });
    toast(t('toast.savedScheme', { name, n: items.length }));
  }
  writeSchemes(schemes);
  schemeNameEl.value = '';
  renderSchemes();
}

function currentName() {
  const typed = schemeNameEl.value.trim();
  if (typed) return typed;
  let n = 1;
  while (schemes.some((s) => s.name === t('scheme.defaultName', { n }))) n += 1;
  return t('scheme.defaultName', { n });
}

function stampForFile() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function exportCurrent() {
  const name = currentName();
  const data = {
    type: 'hourse-layout',
    version: 1,
    name,
    at: Date.now(),
    items: snapshot(),
    style: getStyleSnapshot(),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hourse-${name.replace(/[\\/:*?"<>|]+/g, '_')}-${stampForFile()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t('toast.exported', { name }));
}

function importFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result));
      if (!data || !Array.isArray(data.items)) throw new Error('items');
      const items = data.items
        .filter((p) => p && catalogItem(p.t))
        .map((p) => ({
          t: p.t, v: p.v ?? '', x: Number(p.x), z: Number(p.z), r: Number(p.r) || 0,
        }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z));
      if (!items.length && data.items.length) throw new Error('items');
      recordHistory();
      applyLayout(items);
      if (data.style && typeof data.style === 'object') {
        setStyleSnapshot(data.style);
        renderStyleControls();
      }
      saveLayout();
      renderSchemes();
      const name = data.name || file.name.replace(/\.json$/i, '');
      toast(t('toast.imported', { name, n: placements.length }));
    } catch {
      toast(t('toast.importFailed'), true);
    }
  };
  reader.onerror = () => toast(t('toast.importFailed'), true);
  reader.readAsText(file);
}

function loadScheme(id) {
  const scheme = BUILTINS.find((s) => s.id === id) || schemes.find((s) => s.id === id);
  if (!scheme) return;
  recordHistory();
  applyLayout(scheme.items);
  if (scheme.style) {
    setStyleSnapshot(scheme.style);
    renderStyleControls();
  }
  saveLayout();
  schemePanel.classList.add('hidden');
  buildbar.classList.remove('subpanel');
  toast(t('toast.loadedScheme', { name: scheme.nameKey ? t(scheme.nameKey) : scheme.name, n: placements.length }));
}

function deleteScheme(id) {
  const idx = schemes.findIndex((s) => s.id === id);
  if (idx < 0) return;
  if (!window.confirm(t('scheme.confirmDelete', { name: schemes[idx].name }))) return;
  const [removed] = schemes.splice(idx, 1);
  writeSchemes(schemes);
  renderSchemes();
  toast(t('toast.deletedScheme', { name: removed.name }));
}

function closeSchemePanel() {
  schemePanel.classList.add('hidden');
  buildbar.classList.remove('subpanel');
}

export function initSchemes() {
  migrateLegacyLayout();
  schemes = readSchemes();
  renderSchemes();

  document.getElementById('btn-schemes').addEventListener('click', () => {
    if (schemePanel.classList.contains('hidden')) {
      schemePanel.classList.remove('hidden');
      stylePanel.classList.add('hidden');
      buildbar.classList.add('subpanel');
      schemeNameEl.focus();
    } else {
      closeSchemePanel();
    }
    syncPanelOverlay();
  });

  document.getElementById('scheme-close').addEventListener('click', () => {
    closeSchemePanel();
    syncPanelOverlay();
  });

  document.getElementById('btn-save-scheme').addEventListener('click', saveScheme);
  document.getElementById('btn-export-scheme').addEventListener('click', exportCurrent);
  const fileInput = document.getElementById('scheme-file');
  document.getElementById('btn-import-scheme').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) importFile(file);
    fileInput.value = '';
  });

  schemeNameEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveScheme();
  });
}