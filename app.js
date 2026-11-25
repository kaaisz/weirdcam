'use strict';

const $ = (s) => document.querySelector(s);
const video = $('#video');
const out = $('#out');
const octx = out.getContext('2d');
const small = document.createElement('canvas');
const sctx = small.getContext('2d', { willReadFrequently: true });

const PREVIEW_MAX = 1280; // live preview processing resolution (longest side)
const EXPORT_MAX = 4096;  // saved image resolution cap (longest side)
const ASCII_ASPECT = 0.6; // monospace glyph width / height

const DEFAULTS = {
  mode: 'ascii', size: 12, charset: ' .:-=+*#%@', color: 'color',
  c1: '#0b0b3b', c2: '#ffcc00', bg: '#000000',
  brightness: 0, contrast: 0, saturation: 0, hue: 0, noise: 0,
  invert: false, colorNoise: false,
};
const state = { ...DEFAULTS };

// source: { kind: 'camera' | 'image' | 'video', el, mirror }
let source = null;
let stream = null;
let facing = 'user';
let paused = false;
let dirty = true;

// ---------- pixel processing ----------

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildParams() {
  const a = (state.hue * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const c = state.contrast * 2.55;
  return {
    bright: state.brightness * 1.28,
    contrast: (259 * (c + 255)) / (255 * (259 - c)),
    sat: 1 + state.saturation / 100,
    hueOn: state.hue !== 0,
    hm: [
      0.213 + cs * 0.787 - sn * 0.213, 0.715 - cs * 0.715 - sn * 0.715, 0.072 - cs * 0.072 + sn * 0.928,
      0.213 - cs * 0.213 + sn * 0.143, 0.715 + cs * 0.285 + sn * 0.140, 0.072 - cs * 0.072 - sn * 0.283,
      0.213 - cs * 0.213 - sn * 0.787, 0.715 - cs * 0.715 + sn * 0.715, 0.072 + cs * 0.928 + sn * 0.072,
    ],
    noise: state.noise * 2.0,
    c1: hexToRgb(state.c1),
    c2: hexToRgb(state.c2),
  };
}

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Applies colour adjustments in place. Returns per-pixel luminance (0..1). */
function processPixels(d, count, p) {
  const lum = new Float32Array(count);
  const { bright, contrast, sat, hueOn, hm, noise, c1, c2 } = p;
  const colorNoise = state.colorNoise, invert = state.invert, mode = state.color;
  for (let i = 0, j = 0; j < count; i += 4, j++) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (hueOn) {
      const r0 = r, g0 = g, b0 = b;
      r = hm[0] * r0 + hm[1] * g0 + hm[2] * b0;
      g = hm[3] * r0 + hm[4] * g0 + hm[5] * b0;
      b = hm[6] * r0 + hm[7] * g0 + hm[8] * b0;
    }
    if (sat !== 1) {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
    }
    r = (r - 128) * contrast + 128 + bright;
    g = (g - 128) * contrast + 128 + bright;
    b = (b - 128) * contrast + 128 + bright;
    if (noise) {
      if (colorNoise) {
        r += (Math.random() - 0.5) * noise; g += (Math.random() - 0.5) * noise; b += (Math.random() - 0.5) * noise;
      } else {
        const n = (Math.random() - 0.5) * noise; r += n; g += n; b += n;
      }
    }
    r = clamp(r); g = clamp(g); b = clamp(b);
    if (invert) { r = 255 - r; g = 255 - g; b = 255 - b; }
    const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    lum[j] = L;
    if (mode === 'mono') {
      r = g = b = L * 255;
    } else if (mode === 'duo') {
      r = c1[0] + (c2[0] - c1[0]) * L; g = c1[1] + (c2[1] - c1[1]) * L; b = c1[2] + (c2[2] - c1[2]) * L;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  return lum;
}

// ---------- rendering ----------

function sourceSize() {
  if (!source) return null;
  const el = source.el;
  const w = el.videoWidth || el.naturalWidth || el.width;
  const h = el.videoHeight || el.naturalHeight || el.height;
  return w && h ? [w, h] : null;
}

function fit(w, h, max) {
  const s = Math.min(1, max / Math.max(w, h));
  return [Math.round(w * s), Math.round(h * s)];
}

/** Draws the filtered source into ctx at W x H. */
function render(ctx, W, H) {
  const [sw, sh] = sourceSize();
  // cell size is defined relative to a 1000px-wide frame so preview and export match
  const unit = (state.size * W) / 1000;
  let cols, rows;
  if (state.mode === 'none') { cols = W; rows = H; }
  else if (state.mode === 'pixel') { cols = Math.max(1, Math.round(W / unit)); rows = Math.max(1, Math.round(H / unit)); }
  else { cols = Math.max(1, Math.round(W / (unit * ASCII_ASPECT))); rows = Math.max(1, Math.round(H / unit)); }

  small.width = cols; small.height = rows;
  sctx.save();
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  if (source.mirror) { sctx.translate(cols, 0); sctx.scale(-1, 1); }
  sctx.drawImage(source.el, 0, 0, sw, sh, 0, 0, cols, rows);
  sctx.restore();

  const img = sctx.getImageData(0, 0, cols, rows);
  const lum = processPixels(img.data, cols * rows, buildParams());

  if (state.mode !== 'ascii') {
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, W, H);
    return;
  }

  // ASCII
  const chars = [...state.charset];
  const n = chars.length;
  const cw = W / cols, ch = H / rows;
  ctx.fillStyle = state.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.font = `${Math.ceil(ch * 1.05)}px Menlo, Monaco, "Courier New", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const d = img.data;
  for (let y = 0; y < rows; y++) {
    const cy = (y + 0.5) * ch;
    for (let x = 0; x < cols; x++) {
      const j = y * cols + x;
      const k = Math.min(n - 1, Math.floor(lum[j] * n));
      const c = chars[k];
      if (c === ' ') continue;
      const i = j * 4;
      ctx.fillStyle = `rgb(${d[i]},${d[i + 1]},${d[i + 2]})`;
      ctx.fillText(c, (x + 0.5) * cw, cy);
    }
  }
}

function frame() {
  requestAnimationFrame(frame);
  if (!source) return;
  const live = source.kind !== 'image' && !paused;
  if (!live && !dirty) return;
  const size = sourceSize();
  if (!size) return;
  const [W, H] = fit(size[0], size[1], PREVIEW_MAX);
  if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
  render(octx, W, H);
  dirty = false;
}
requestAnimationFrame(frame);

// ---------- sources ----------

function stopStream() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}

async function startCamera() {
  stopStream();
  clearMedia();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (e) {
    showHint('カメラを起動できませんでした: ' + e.message);
    return;
  }
  video.srcObject = stream;
  video.loop = false;
  await video.play().catch(() => {});
  source = { kind: 'camera', el: video, mirror: facing === 'user' };
  setPaused(false);
  showHint(null);
}

function clearMedia() {
  if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); }
  video.srcObject = null;
}

function openFile(file) {
  if (!file) return;
  stopStream();
  clearMedia();
  const url = URL.createObjectURL(file);
  if (file.type.startsWith('video/')) {
    video.src = url;
    video.loop = true;
    video.play().catch(() => {});
    source = { kind: 'video', el: video, mirror: false };
    setPaused(false);
  } else {
    const img = new Image();
    img.onload = () => { source = { kind: 'image', el: img, mirror: false }; dirty = true; showHint(null); };
    img.onerror = () => showHint('この画像形式は読み込めませんでした');
    img.src = url;
  }
  showHint(null);
}

function showHint(msg) {
  const h = $('#hint');
  h.hidden = !msg;
  if (msg) h.textContent = msg;
}

function setPaused(p) {
  paused = p;
  if (source && source.el === video) p ? video.pause() : video.play().catch(() => {});
  $('#btnPause').textContent = p ? '▶️' : '⏸';
  dirty = true;
}

// ---------- save ----------

async function save() {
  const size = sourceSize();
  if (!size) return;
  const [W, H] = fit(size[0], size[1], EXPORT_MAX);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  render(c.getContext('2d'), W, H);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const name = `ascii-cam-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    // iOS: share sheet → 「画像を保存」でカメラロールへ
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- UI ----------

const sliders = ['size', 'brightness', 'contrast', 'saturation', 'hue', 'noise'];

function syncUI() {
  for (const id of sliders) {
    $('#' + id).value = state[id];
    $('#' + id + 'Val').textContent = state[id];
  }
  for (const id of ['c1', 'c2', 'bg', 'charset']) $('#' + id).value = state[id];
  $('#invert').checked = state.invert;
  $('#colorNoise').checked = state.colorNoise;
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.mode));
  document.querySelectorAll('#colorSeg button').forEach((b) => b.classList.toggle('on', b.dataset.color === state.color));
  $('#charsetRow').hidden = state.mode !== 'ascii';
  $('#bgRow').hidden = state.mode !== 'ascii';
  $('#duoColors').hidden = state.color !== 'duo';
  $('#size').disabled = state.mode === 'none';
  dirty = true;
  try { localStorage.setItem('ascii-cam', JSON.stringify(state)); } catch {}
}

for (const id of sliders) $('#' + id).addEventListener('input', (e) => { state[id] = +e.target.value; syncUI(); });
for (const id of ['c1', 'c2', 'bg', 'charset']) $('#' + id).addEventListener('input', (e) => { state[id] = e.target.value; syncUI(); });
for (const id of ['invert', 'colorNoise']) $('#' + id).addEventListener('change', (e) => { state[id] = e.target.checked; syncUI(); });
$('#modeSeg').addEventListener('click', (e) => { if (e.target.dataset.mode) { state.mode = e.target.dataset.mode; syncUI(); } });
$('#colorSeg').addEventListener('click', (e) => { if (e.target.dataset.color) { state.color = e.target.dataset.color; syncUI(); } });
$('#btnReset').addEventListener('click', () => { Object.assign(state, DEFAULTS); syncUI(); });

$('#btnCamera').addEventListener('click', startCamera);
$('#btnFlip').addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); });
$('#btnPause').addEventListener('click', () => setPaused(!paused));
$('#btnShutter').addEventListener('click', save);
$('#btnPanel').addEventListener('click', () => $('#panel').classList.toggle('hidden'));
$('#file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });

// drag & drop (Mac / Finder)
let dragDepth = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#drop').hidden = false; });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  openFile(e.dataTransfer.files[0]);
});

// keyboard: space = shutter
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); save(); }
});

try { Object.assign(state, JSON.parse(localStorage.getItem('ascii-cam')) || {}); } catch {}
syncUI();
if (navigator.mediaDevices?.getUserMedia) startCamera();
else showHint('このブラウザではカメラが使えません。🖼️ から画像・動画を選択してください');
