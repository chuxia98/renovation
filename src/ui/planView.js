import { createPlanCanvas } from '../minimap.js';
import { isWalkable, placements } from '../core/furnitureState.js';
import { t } from '../i18n.js';
import { toast } from './toast.js';

const overlay = document.getElementById('plan-view');
const canvas = document.getElementById('plan-canvas');
const closeBtn = document.getElementById('plan-close');
const minimap = document.getElementById('minimap');

let controlsRef = null;
let view = null;
let open = false;
let wasEnabled = true;

function getState() {
  return {
    x: controlsRef?.pos.x ?? 0,
    z: controlsRef?.pos.z ?? 0,
    yaw: controlsRef?.yaw ?? 0,
    placements,
  };
}

function fit() {
  if (!view) return;
  const maxW = Math.max(360, Math.min(window.innerWidth - 80, 1100));
  const maxH = Math.max(240, window.innerHeight - 180);
  view.setWidth(maxW);
  if (view.cssHeight > maxH) {
    view.setWidth(Math.floor(maxW * (maxH / view.cssHeight)));
  }
}

export function openPlan() {
  if (!view || open) return;
  open = true;
  if (controlsRef) {
    wasEnabled = controlsRef.enabled;
    controlsRef.enabled = false;
    controlsRef.keys.clear();
    controlsRef.setTouchInput(0, 0);
    controlsRef.unlock();
    controlsRef.cancelDrag();
  }
  document.body.classList.add('plan-open');
  overlay.classList.remove('hidden');
  fit();
  view.draw();
}

export function closePlan() {
  if (!open) return;
  open = false;
  overlay.classList.add('hidden');
  document.body.classList.remove('plan-open');
  if (controlsRef) {
    controlsRef.enabled = wasEnabled;
    controlsRef.keys.clear();
  }
}

export function togglePlan() {
  if (open) closePlan();
  else openPlan();
}

export function isPlanOpen() {
  return open;
}

export function drawPlan() {
  if (open) view?.draw();
}

export function refreshPlan() {
  if (open) view?.draw();
}

function resizePlan() {
  if (!open) return;
  fit();
  view.draw();
}

export function initPlanView({ controls }) {
  controlsRef = controls;
  view = createPlanCanvas(canvas, getState, { cssWidth: 900, rooms: true });
  minimap?.addEventListener('click', openPlan);
  closeBtn?.addEventListener('click', closePlan);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) closePlan();
  });
  canvas?.addEventListener('click', (e) => {
    const p = view.toWorld(e.clientX, e.clientY);
    if (!isWalkable(p.x, p.z)) {
      toast(t('toast.noSpot'), true);
      return;
    }
    controlsRef.teleport(p.x, p.z);
    view.draw();
    toast(t('toast.teleported'));
  });
  window.addEventListener('resize', resizePlan);
}
