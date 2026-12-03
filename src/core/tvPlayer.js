import * as THREE from 'three';

// 电视直播：所有电视屏幕共用同一个 video 元素与纹理，
// hls.js 只在用户打开开关时按需动态加载，避免增加首屏体积
export const TV_DEFAULT_URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

let root = null;
let enabled = false;
let url = TV_DEFAULT_URL;
// 默认静音：浏览器只允许静音视频自动起播，声音由设置面板手动开启
let muted = true;
let video = null;
let videoMaterial = null;
let hls = null;
let loadToken = 0;
let errorHandler = null;

export function bindTvRoot(group) {
  root = group;
}

export function onTvError(handler) {
  errorHandler = handler;
}

function ensureVideo() {
  if (video) return;
  video = document.createElement('video');
  // 跨域流必须带 CORS 头，否则 WebGL 拒绝上传视频帧
  video.crossOrigin = 'anonymous';
  video.muted = muted;
  video.playsInline = true;
  video.loop = true;
  video.preload = 'auto';
  video.setAttribute('playsinline', '');
  video.addEventListener('playing', () => {
    if (enabled) applyMaterials();
  });
  video.addEventListener('error', () => {
    if (enabled) fail();
  });

  const texture = new THREE.VideoTexture(video);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  // 屏幕是自发光面，不参与场景色调映射，保持画面本身的亮度
  videoMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
}

function applyMaterials() {
  if (!root) return;
  root.traverse((obj) => {
    if (!obj.userData.tvScreen) return;
    obj.material = enabled ? videoMaterial : obj.userData.tvScreenOff;
  });
}

function stopPlayback() {
  loadToken += 1;
  if (hls) {
    hls.destroy();
    hls = null;
  }
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

function fail() {
  stopPlayback();
  errorHandler?.();
}

// 按扩展名区分 HLS 与渐进式视频（mp4/webm 等）
function isHlsSource(src) {
  try {
    return new URL(src, document.baseURI).pathname.toLowerCase().endsWith('.m3u8');
  } catch {
    return /\.m3u8(?:[?#]|$)/i.test(src);
  }
}

// 有声自动播放可能被浏览器拒绝，此时退回静音起播，避免整块电视失效
async function playVideo() {
  try {
    await video.play();
  } catch (err) {
    if (video.muted) throw err;
    video.muted = true;
    await video.play();
  }
}

async function startPlayback() {
  stopPlayback();
  const token = loadToken;
  try {
    // mp4/webm 直接交给 <video>，不加载 hls.js
    if (!isHlsSource(url)) {
      video.src = url;
      await playVideo();
      return;
    }
    const { default: Hls } = await import('hls.js');
    if (token !== loadToken || !enabled) return;
    if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal && enabled) fail();
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
    } else {
      throw new Error('HLS is not supported in this browser');
    }
    await playVideo();
  } catch {
    if (token === loadToken && enabled) fail();
  }
}

export function setTvEnabled(on) {
  enabled = !!on;
  if (enabled) {
    ensureVideo();
    // 等首帧解码后再切换材质，加载期间保留熄屏反射
    startPlayback();
  } else {
    stopPlayback();
    applyMaterials();
  }
}

export function setTvMuted(next) {
  muted = !!next;
  if (video) video.muted = muted;
}

export function setTvUrl(next) {
  const value = (next || '').trim() || TV_DEFAULT_URL;
  if (value === url) return;
  url = value;
  if (enabled) startPlayback();
}

export function refreshTvScreens() {
  applyMaterials();
}
