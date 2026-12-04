import * as THREE from 'three';
import { t } from '../i18n.js';
import {
  CATALOG, catalogItem, catalogVariants, furnitureVariant, createFurniture, applyGhostMaterial,
} from '../furniture.js';
import {
  furnitureGroup, placements, checkPlacement, addFurniture, saveLayout,
  recordHistory, undoLayout, redoLayout, canUndo, canRedo,
} from '../core/furnitureState.js';
import { scene, camera, invalidateShadows } from '../core/scene.js';
import { toast } from './toast.js';
import { syncPanelOverlay } from './panelOverlay.js';

const body = document.body;
const buildbar = document.getElementById('buildbar');
const catalogEl = document.getElementById('catalog');
const variantBarEl = document.getElementById('variant-bar');
const variantTitleEl = document.getElementById('variant-title');
const variantOptionsEl = document.getElementById('variant-options');
const variantDoneEl = document.getElementById('variant-done');
const variantDeleteEl = document.getElementById('variant-delete');
const modeEl = document.getElementById('mode');
const schemePanel = document.getElementById('scheme-panel');
const stylePanel = document.getElementById('style-panel');
const sizeTagEl = document.getElementById('size-tag');
const undoBtn = document.getElementById('btn-undo');
const redoBtn = document.getElementById('btn-redo');

// 尺寸标签每帧跟随机位移动，但文字只在换件/旋转时变化，避免每帧重写文本节点
let sizeTagText = '';

let controlsRef = null;
let ctxRef = null;
let touchMode = false;

let buildMode = false;
let ghost = null;
let ghostType = null;
let ghostVariant = null;
let ghostRot = 0;
let ghostValid = false;
let editing = null;
let drag = null;
const pointer = new THREE.Vector2(0, -0.35);
const raycaster = new THREE.Raycaster();
const dragPoint = new THREE.Vector3();
const ndc = new THREE.Vector2();

// 选中指示环：点选家具时贴地显示，标明选中/删除目标
const selectRing = new THREE.Mesh(
  new THREE.RingGeometry(0.9, 1, 48),
  new THREE.MeshBasicMaterial({ color: 0xe0a96d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
);
selectRing.rotation.x = -Math.PI / 2;
selectRing.visible = false;

function showSelectRing(group) {
  const bb = new THREE.Box3().setFromObject(group);
  const size = bb.getSize(new THREE.Vector3());
  const center = bb.getCenter(new THREE.Vector3());
  selectRing.scale.setScalar(Math.max(size.x, size.z) * 0.5 + 0.1);
  selectRing.position.set(center.x, 0.02, center.z);
  selectRing.visible = true;
}

function hideSelectRing() {
  selectRing.visible = false;
}

export function syncHistoryButtons() {
  if (undoBtn) undoBtn.disabled = !canUndo();
  if (redoBtn) redoBtn.disabled = !canRedo();
}

// 选中/预览家具上方实时显示宽 × 深与角度
export function updateBuildOverlay() {
  if (!sizeTagEl) return;
  const target = editing
    ? { group: editing.group, type: editing.t, variant: editing.v, rot: editing.r, valid: true }
    : (buildMode && ghost && ghost.visible && !editing)
      ? { group: ghost, type: ghostType, variant: ghostVariant, rot: ghostRot, valid: ghostValid }
      : null;
  if (!target || !target.group) {
    sizeTagEl.classList.add('hidden');
    return;
  }
  const variant = furnitureVariant(target.type, target.variant);
  if (!variant) {
    sizeTagEl.classList.add('hidden');
    return;
  }
  const box = new THREE.Box3().setFromObject(target.group);
  if (box.isEmpty()) {
    sizeTagEl.classList.add('hidden');
    return;
  }
  const p = box.getCenter(new THREE.Vector3());
  p.y = box.max.y + 0.14;
  p.project(camera);
  if (p.z > 1 || p.z < -1) {
    sizeTagEl.classList.add('hidden');
    return;
  }
  const x = Math.max(64, Math.min(window.innerWidth - 64, (p.x * 0.5 + 0.5) * window.innerWidth));
  const y = Math.max(46, Math.min(window.innerHeight - 16, (-p.y * 0.5 + 0.5) * window.innerHeight));
  const text = `${itemName(target.type)} · ${variant.w.toFixed(2)} × ${variant.d.toFixed(2)} m · ${Math.round(target.rot)}°`;
  if (text !== sizeTagText) {
    sizeTagEl.textContent = text;
    sizeTagText = text;
  }
  sizeTagEl.classList.toggle('bad', !target.valid);
  sizeTagEl.classList.remove('hidden');
  sizeTagEl.style.left = `${x}px`;
  sizeTagEl.style.top = `${y}px`;
}

export function itemName(id) {
  return t(`catalog.${id}`);
}

function catalogLabel(item) {
  return `${itemName(item.id)}<span class="cat-size">${item.w.toFixed(2)} × ${item.d.toFixed(2)} m</span>`;
}

export function renderCatalogLabels() {
  for (const btn of catalogEl.children) {
    const item = catalogItem(btn.dataset.id);
    if (item) btn.innerHTML = catalogLabel(item);
  }
}

function selectType(id) {
  editing = null;
  hideSelectRing();
  ghostType = id;
  ghostVariant = null;
  ghostRot = 0;
  setActiveCatalog(id);
  rebuildGhost();
  renderVariantBar();
  updateGhost();
}

function setActiveCatalog(id) {
  for (const btn of catalogEl.children) btn.classList.toggle('active', btn.dataset.id === id);
}

function activeGhostVariant(item) {
  const variants = catalogVariants(item);
  return variants.find((v) => v.id === ghostVariant)?.id ?? variants[0].id;
}

export function renderVariantBar() {
  const target = editing ? editing.t : ghostType;
  const item = target ? catalogItem(target) : null;
  const variants = item ? catalogVariants(item) : [];
  if (!editing && variants.length < 2) {
    variantBarEl.classList.add('hidden');
    return;
  }
  const active = editing ? editing.v : activeGhostVariant(item);
  variantBarEl.classList.remove('hidden');
  const titleKey = editing && variants.length < 2 ? 'build.selected' : 'build.variantTitle';
  variantTitleEl.textContent = `${itemName(item.id)} · ${t(titleKey)}`;
  variantOptionsEl.textContent = '';
  if (variants.length >= 2) {
    for (const v of variants) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'variant-item';
      btn.classList.toggle('active', v.id === active);
      btn.textContent = t(`variant.${item.id}.${v.id}`);
      btn.addEventListener('click', () => chooseVariant(v.id));
      variantOptionsEl.appendChild(btn);
    }
  }
  variantDoneEl.classList.toggle('hidden', !editing);
  variantDeleteEl.classList.toggle('hidden', !editing);
}

function chooseVariant(variantId) {
  const target = editing ? editing.t : ghostType;
  if (!target) return;
  const variant = furnitureVariant(target, variantId);
  if (!variant) return;
  if (editing) {
    if (editing.v === variant.id) return;
    recordHistory();
    const group = createFurniture(editing.t, variant.id);
    group.position.copy(editing.group.position);
    group.rotation.copy(editing.group.rotation);
    furnitureGroup.remove(editing.group);
    furnitureGroup.add(group);
    invalidateShadows();
    editing.group = group;
    editing.v = variant.id;
    showSelectRing(group);
    saveLayout();
    renderVariantBar();
    syncHistoryButtons();
    return;
  }
  ghostVariant = variant.id;
  rebuildGhost();
  renderVariantBar();
  updateGhost();
}

function openVariantEditor(entry) {
  const item = catalogItem(entry.t);
  if (!item) return false;
  editing = entry;
  setActiveCatalog(entry.t);
  if (ghost) ghost.visible = false;
  showSelectRing(entry.group);
  renderVariantBar();
  return true;
}

function finishEditing() {
  if (!editing) return;
  ghostType = editing.t;
  ghostVariant = editing.v;
  ghostRot = Math.round(editing.r);
  editing = null;
  hideSelectRing();
  setActiveCatalog(ghostType);
  rebuildGhost();
  renderVariantBar();
  updateGhost();
}

function placementUnderPointer(clientX, clientY) {
  const ndc = new THREE.Vector2(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(furnitureGroup.children, true);
  if (!hits.length) return null;
  let obj = hits[0].object;
  while (obj.parent && obj.parent !== furnitureGroup) obj = obj.parent;
  return placements.find((p) => p.group === obj) ?? null;
}

function rebuildGhost() {
  if (ghost) {
    scene.remove(ghost);
    ghost = null;
  }
  if (!ghostType) return;
  ghost = createFurniture(ghostType, ghostVariant);
  ghost.position.y = 0.005;
  applyGhostMaterial(ghost, true);
  scene.add(ghost);
  ghostValid = true;
}

function updateGhost() {
  if (!buildMode || !ghost || editing) return;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(floorMeshesRef, false);
  if (!hits.length) {
    ghost.visible = false;
    ghostValid = false;
    return;
  }
  const p = hits[0].point;
  const x = Math.round(p.x / 0.05) * 0.05;
  const z = Math.round(p.z / 0.05) * 0.05;
  ghost.visible = true;
  ghost.position.set(x, 0.005, z);
  ghost.rotation.y = THREE.MathUtils.degToRad(ghostRot);

  const valid = checkPlacement(ghostType, x, z, ghostRot, ghostVariant);
  if (valid !== ghostValid) {
    ghostValid = valid;
    applyGhostMaterial(ghost, valid);
  }
}

let floorMeshesRef = [];

export function enterBuild() {
  if (buildMode) return;
  buildMode = true;
  controlsRef.enabled = true;
  controlsRef.lookOnly = true;
  controlsRef.unlock();
  ctxRef.resetJoystick();
  body.classList.add('build');
  buildbar.classList.remove('hidden');
  modeEl.classList.add('build');
  ctxRef.updateModeLabel();
  renderVariantBar();
  syncHistoryButtons();
  if (ghostType) {
    if (!ghost) rebuildGhost();
    pointer.set(0, -0.35);
    updateGhost();
  }
}

export function exitBuild() {
  buildMode = false;
  editing = null;
  hideSelectRing();
  controlsRef.enabled = true;
  controlsRef.lookOnly = false;
  body.classList.remove('build');
  buildbar.classList.add('hidden');
  buildbar.classList.remove('subpanel');
  schemePanel.classList.add('hidden');
  stylePanel.classList.add('hidden');
  syncPanelOverlay();
  modeEl.classList.remove('build');
  ctxRef.updateModeLabel();
  renderVariantBar();
  drag = null;
  sizeTagEl?.classList.add('hidden');
  if (ghost) {
    scene.remove(ghost);
    ghost = null;
  }
}

export function toggleBuild() {
  if (buildMode) exitBuild();
  else enterBuild();
}

export function isActive() {
  return buildMode;
}

function placeGhost() {
  if (!ghost || !ghost.visible) return;
  if (!ghostValid) {
    toast(t('toast.noFit'), true);
    return;
  }
  const x = +ghost.position.x.toFixed(3);
  const z = +ghost.position.z.toFixed(3);
  const r = Math.round(ghostRot);
  addFurniture(ghostType, x, z, r, true, ghostVariant);
  syncHistoryButtons();
  toast(t('toast.placed', { name: itemName(ghostType), n: placements.length }));
  updateGhost();
  // 触屏没有悬停指针，放置后隐藏预览，避免盖住刚放下的家具
  if (touchMode) ghost.visible = false;
}

function removePlacement(entry) {
  const idx = placements.indexOf(entry);
  if (idx < 0) return;
  recordHistory();
  if (drag?.entry === entry) drag = null;
  placements.splice(idx, 1);
  furnitureGroup.remove(entry.group);
  invalidateShadows();
  if (editing === entry) {
    editing = null;
    hideSelectRing();
    renderVariantBar();
  }
  saveLayout();
  syncHistoryButtons();
  toast(t('toast.removed', { name: itemName(entry.t) }));
}

export function removeUnderPointer(clientX, clientY) {
  const hit = placementUnderPointer(clientX, clientY);
  if (hit) removePlacement(hit);
}

export function deleteTarget() {
  const target = editing ?? placements[placements.length - 1];
  if (target) removePlacement(target);
}

export function rotateGhost() {
  if (editing) {
    const next = (Math.round(editing.r) + 15) % 360;
    if (!checkPlacement(editing.t, editing.x, editing.z, next, editing.v, editing)) {
      toast(t('toast.noFit'), true);
      return;
    }
    recordHistory();
    editing.r = next;
    editing.group.rotation.y = THREE.MathUtils.degToRad(next);
    invalidateShadows();
    showSelectRing(editing.group);
    saveLayout();
    syncHistoryButtons();
    return;
  }
  ghostRot = (ghostRot + 15) % 360;
  updateGhost();
}

// 拖动已摆放家具：按下时接管指针，移动时以 5cm 网格吸附并做碰撞校验
export function beginDrag(clientX, clientY) {
  if (!buildMode || touchMode) return false;
  const hit = placementUnderPointer(clientX, clientY);
  if (!hit) return false;
  controlsRef.cancelDrag();
  openVariantEditor(hit);
  ndc.set(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const grabbed = raycaster.intersectObject(hit.group, true)[0]?.point;
  const planeY = grabbed ? Math.min(1.6, Math.max(0.05, grabbed.y)) : 0.4;
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
  const p = raycaster.ray.intersectPlane(plane, dragPoint);
  drag = {
    entry: hit,
    plane,
    offsetX: p ? hit.x - p.x : 0,
    offsetZ: p ? hit.z - p.z : 0,
    moved: false,
    recorded: false,
  };
  return true;
}

export function endDrag() {
  if (!drag) return false;
  const d = drag;
  drag = null;
  if (!d.moved) return false;
  saveLayout();
  syncHistoryButtons();
  toast(t('toast.moved', { name: itemName(d.entry.t) }));
  return true;
}

export function undoEdit() {
  if (!undoLayout()) {
    toast(t('toast.nothingToUndo'));
    return;
  }
  refreshAfterHistory();
  toast(t('toast.undone'));
}

export function redoEdit() {
  if (!redoLayout()) {
    toast(t('toast.nothingToRedo'));
    return;
  }
  refreshAfterHistory();
  toast(t('toast.redone'));
}

function refreshAfterHistory() {
  drag = null;
  editing = null;
  hideSelectRing();
  renderVariantBar();
  if (buildMode && ghostType) {
    rebuildGhost();
    updateGhost();
  } else if (ghost) {
    scene.remove(ghost);
    ghost = null;
  }
  syncHistoryButtons();
}

export function escapeBuild() {
  if (editing) finishEditing();
  else if (buildMode) exitBuild();
}

// 点按：选中家具进编辑条；否则落预览/放置
export function handleTap(clientX, clientY) {
  const hit = placementUnderPointer(clientX, clientY);
  if (hit && openVariantEditor(hit)) return;
  if (editing) {
    finishEditing();
    return;
  }
  pointer.set(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
  updateGhost();
  if (!ghostType) toast(t('toast.pickItem'));
  else if (!ghost || !ghost.visible) toast(t('toast.tapFloor'));
  else placeGhost();
}

function dragMove(clientX, clientY) {
  ndc.set(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  if (!raycaster.ray.intersectPlane(drag.plane, dragPoint)) return;
  const x = Math.round((dragPoint.x + drag.offsetX) / 0.05) * 0.05;
  const z = Math.round((dragPoint.z + drag.offsetZ) / 0.05) * 0.05;
  if (x === drag.entry.x && z === drag.entry.z) return;
  if (!checkPlacement(drag.entry.t, x, z, drag.entry.r, drag.entry.v, drag.entry)) return;
  if (!drag.recorded) {
    recordHistory();
    drag.recorded = true;
  }
  drag.entry.x = +x.toFixed(3);
  drag.entry.z = +z.toFixed(3);
  drag.entry.group.position.set(drag.entry.x, 0, drag.entry.z);
  invalidateShadows();
  drag.moved = true;
  showSelectRing(drag.entry.group);
}

export function pointerMove(e) {
  if (!buildMode || e.pointerType !== 'mouse') return;
  if (drag) {
    dragMove(e.clientX, e.clientY);
    return;
  }
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  updateGhost();
}

export function initBuildMode({ controls, ctx, isTouch, floorMeshes }) {
  controlsRef = controls;
  ctxRef = ctx;
  touchMode = isTouch;
  floorMeshesRef = floorMeshes;
  scene.add(furnitureGroup);
  scene.add(selectRing);

  for (const item of CATALOG) {
    const btn = document.createElement('button');
    btn.className = 'cat-item';
    btn.dataset.id = item.id;
    btn.innerHTML = catalogLabel(item);
    btn.addEventListener('click', () => selectType(item.id));
    catalogEl.appendChild(btn);
  }

  variantDoneEl.addEventListener('click', finishEditing);
  variantDeleteEl.addEventListener('click', () => {
    if (editing) removePlacement(editing);
  });
  undoBtn?.addEventListener('click', undoEdit);
  redoBtn?.addEventListener('click', redoEdit);
  syncHistoryButtons();
}