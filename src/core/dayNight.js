import * as THREE from 'three';

export const DAYLIGHT_KEY = 'hourse-daylight-v1';

// 6:00 日出、18:00 日落；正午太阳在南侧仰角 60°
const SUNRISE = 6;
const MAX_ELEVATION = THREE.MathUtils.degToRad(60);
const SUN_TARGET = new THREE.Vector3(5.2, 0.4, 5.8);
const SUN_DISTANCE = 22;
const CYCLE_SECONDS = 180;
const DEFAULT_HOUR = 15;

// 白天让直射日光成为主光，窗洞点光源只做近窗补光
const BASE_SUN = 2.7;
// 窗洞补光改成点光源后，基础环境光需要抬高，保证室内没有大面积死黑
const BASE_HEMI = 0.7;
const BASE_AMBIENT = 0.33;
const BASE_ENV = 0.44;
const BASE_WINDOW = 1.9;
const BASE_LAMP_GLOW = 2.2;
// 太阳位移超过该距离（米）才重算阴影贴图：日夜循环每帧推进时，
// 逐帧重绘整张阴影贴图等于每帧多渲染一遍全场景
const SHADOW_SUN_STEP = 0.2;

const C = {
  sunHigh: new THREE.Color(0xfff0d6),
  sunLow: new THREE.Color(0xffa766),
  skyDay: new THREE.Color(0xffffff),
  skyDusk: new THREE.Color(0xffc39c),
  skyNight: new THREE.Color(0x27384f),
  fogDay: new THREE.Color(0xe4edf2),
  fogDusk: new THREE.Color(0xe7c9ab),
  fogNight: new THREE.Color(0x0f1823),
  hemiSkyDay: new THREE.Color(0xf3eee4),
  hemiSkyNight: new THREE.Color(0x33465f),
  hemiGroundDay: new THREE.Color(0xa38b73),
  hemiGroundNight: new THREE.Color(0x171c23),
  // 窗洞面光偏暖：阴天/背光墙面不应被冷蓝天空压成灰蓝
  windowDay: new THREE.Color(0xf5eee1),
  windowDusk: new THREE.Color(0xffb27a),
};

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapHour(hour) {
  return ((hour % 24) + 24) % 24;
}

export function formatHour(hour) {
  const total = Math.round(wrapHour(hour) * 60) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// 纯函数：给定时刻（0–24）返回整场景的日照参数，便于测试与调参
export function daylightState(hour) {
  const h = wrapHour(hour);
  // 6:00 东 → 12:00 南 → 18:00 西 → 0:00 北
  const a = ((h - SUNRISE) / 24) * Math.PI * 2;
  const elevation = Math.sin(a) * MAX_ELEVATION;
  const elevationDeg = THREE.MathUtils.radToDeg(elevation);

  const daylight = smoothstep(1, 14, elevationDeg);
  // 地平线附近冷暖交界最明显，正午归零
  const dusk = smoothstep(-3, 4, elevationDeg) * (1 - smoothstep(4, 26, elevationDeg));

  const horizontal = Math.cos(elevation) * SUN_DISTANCE;
  const sunPos = {
    x: SUN_TARGET.x + Math.cos(a) * horizontal,
    y: SUN_TARGET.y + Math.sin(elevation) * SUN_DISTANCE,
    z: SUN_TARGET.z + Math.sin(a) * horizontal,
  };

  return {
    hour: h,
    daylight,
    dusk,
    sun: {
      ...sunPos,
      intensity: BASE_SUN * daylight,
      color: C.sunLow.clone().lerp(C.sunHigh, smoothstep(6, 28, elevationDeg)),
    },
    skyColor: C.skyNight.clone().lerp(C.skyDay, daylight).lerp(C.skyDusk, dusk),
    fogColor: C.fogNight.clone().lerp(C.fogDay, daylight).lerp(C.fogDusk, dusk),
    hemiSky: C.hemiSkyNight.clone().lerp(C.hemiSkyDay, daylight),
    hemiGround: C.hemiGroundNight.clone().lerp(C.hemiGroundDay, daylight),
    hemiIntensity: BASE_HEMI * daylight + 0.14,
    ambientIntensity: BASE_AMBIENT * daylight + 0.085,
    envIntensity: BASE_ENV * daylight + 0.08,
    windowColor: C.windowDay.clone().lerp(C.windowDusk, dusk),
    windowPower: BASE_WINDOW * smoothstep(-1, 8, elevationDeg),
    // 白天吸顶灯只留一点补光，主要明暗交给日光；入夜后恢复到正常亮度
    lampBoost: 0.3 + 1.9 * (1 - daylight),
    // 白天顶灯只是白色灯罩，不该像夜里那样发光；入夜后恢复
    lampGlow: BASE_LAMP_GLOW * (0.08 + 0.92 * (1 - daylight)),
  };
}

export function createDayNight({
  scene, sun, hemi, ambient, sky, ceilingLights, windowLights, lampMat, ceilMat,
  invalidateShadows,
}) {
  const listeners = new Set();
  let hour = DEFAULT_HOUR;
  let auto = false;
  let lastEmitHour = -1;
  // 流畅档会关掉窗洞点光源，用整体提高半球光/环境光来补基础亮度
  let fillBoost = 1;
  let lastShadowSun = null;

  try {
    const data = JSON.parse(localStorage.getItem(DAYLIGHT_KEY) || 'null');
    if (Number.isFinite(data?.hour)) hour = wrapHour(data.hour);
    auto = data?.auto === true;
  } catch {
    // 存档损坏时回到默认时间
  }

  function apply() {
    const s = daylightState(hour);
    sun.position.set(s.sun.x, s.sun.y, s.sun.z);
    sun.color.copy(s.sun.color);
    sun.intensity = s.sun.intensity;

    hemi.color.copy(s.hemiSky);
    hemi.groundColor.copy(s.hemiGround);
    hemi.intensity = s.hemiIntensity * fillBoost;
    ambient.intensity = s.ambientIntensity * fillBoost;

    sky.material.color.copy(s.skyColor);
    scene.fog.color.copy(s.fogColor);
    scene.environmentIntensity = s.envIntensity;

    // 窗洞点光源只补近窗区域，强度随太阳高度变化；手机流畅档会整体隐藏它们
    for (const l of windowLights) {
      l.color.copy(s.windowColor);
      l.intensity = l.userData.off ? 0 : l.userData.basePower * (s.windowPower / BASE_WINDOW);
    }
    for (const l of ceilingLights) {
      l.intensity = l.userData.off ? 0 : l.userData.basePower * s.lampBoost;
    }
    lampMat.emissiveIntensity = s.lampGlow;
    // 吊顶自发光只用来近似「灯罩朝上的反弹光」：白天由日光/环境光负责，
    // 夜里按实际亮着的筒灯比例给量，全部关灯后归零，否则熄灯后吊顶仍在发光
    const onCount = ceilingLights.reduce((n, l) => n + (l.userData.off ? 0 : 1), 0);
    const lampRatio = ceilingLights.length ? onCount / ceilingLights.length : 0;
    ceilMat.emissiveIntensity =
      0.2 * (0.55 + 0.45 * s.daylight) * (s.daylight + (1 - s.daylight) * lampRatio);
    // 太阳位置变了，缓存下来的阴影贴图失效；位移不够小时先复用旧贴图
    if (!lastShadowSun
      || lastShadowSun.distanceToSquared(sun.position) > SHADOW_SUN_STEP * SHADOW_SUN_STEP) {
      lastShadowSun = sun.position.clone();
      invalidateShadows?.();
    }
  }

  function emit(force = false) {
    // 自动循环每帧推进；面板读数只需分钟级刷新，避免 60fps 写 DOM
    if (!force && Math.abs(hour - lastEmitHour) < 1 / 240) return;
    lastEmitHour = hour;
    for (const fn of listeners) fn(hour, auto);
  }

  function save() {
    try {
      localStorage.setItem(DAYLIGHT_KEY, JSON.stringify({ hour: +hour.toFixed(3), auto }));
    } catch {
      // localStorage 不可用时静默跳过
    }
  }

  function setHour(value) {
    const v = Number(value);
    if (!Number.isFinite(v)) return;
    hour = wrapHour(v);
    apply();
    emit(true);
    save();
  }

  function setAuto(value) {
    auto = !!value;
    save();
    emit(true);
  }

  function update(dt) {
    if (!auto) return;
    hour = wrapHour(hour + (dt * 24) / CYCLE_SECONDS);
    apply();
    emit();
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  window.addEventListener('pagehide', save);
  apply();

  return {
    get hour() { return hour; },
    get auto() { return auto; },
    setHour,
    setAuto,
    update,
    onChange,
    refresh: apply,
    setFillBoost(v) {
      fillBoost = v;
      apply();
    },
  };
}
