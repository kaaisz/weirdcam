'use strict';

const $ = (s) => document.querySelector(s);
const video = $('#video');
const out = $('#out');
const octx = out.getContext('2d');
const small = document.createElement('canvas');
const sctx = small.getContext('2d', { willReadFrequently: true });
const blurCanvas = document.createElement('canvas');
const bctx = blurCanvas.getContext('2d');
const padCanvas = document.createElement('canvas');
const pctx = padCanvas.getContext('2d');
const glowCanvas = document.createElement('canvas');
const gctx = glowCanvas.getContext('2d');
const maskCanvas = document.createElement('canvas');
const mctx = maskCanvas.getContext('2d');

const PREVIEW_MAX = 1280; // live preview processing resolution (longest side)
const EXPORT_MAX = 4096;  // saved image resolution cap (longest side)
const ASCII_ASPECT = 0.6; // monospace glyph width / height

const DEFAULTS = {
  mode: 'ascii', size: 12, charset: ' .:-=+*#%@', color: 'color', dither: 'bayer',
  c1: '#0b0b3b', c2: '#ffcc00', bg: '#000000',
  brightness: 0, contrast: 0, saturation: 0, hue: 0, noise: 5, glitch: 35, wear: 35,
  invert: false, colorNoise: false, aspect: 'fit',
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

// ---------- 1-bit dithering ----------

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const RANK4 = [0, 2, 1, 3];
// Oriented ordered-dither matrices: mid-tones turn into lines along the given direction.
// lineMatrix(f): f(x, y) -> [index across lines, index along line]
const lineMatrix = (f) => {
  const m = new Float32Array(16);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const [a, b] = f(x, y);
    m[y * 4 + x] = (RANK4[a] * 4 + RANK4[b] + 0.5) / 16;
  }
  return m;
};
const PATTERNS = [
  lineMatrix((x, y) => [x, y]),               // vertical lines
  lineMatrix((x, y) => [(x + y) % 4, y]),     // diagonal /
  lineMatrix((x, y) => [y, x]),               // horizontal lines
  lineMatrix((x, y) => [(x - y + 4) % 4, y]), // diagonal \
];

/** Returns Uint8Array of 0/1 (1 = light) for a lum grid. */
function dither(lum, cols, rows, type) {
  const bits = new Uint8Array(cols * rows);
  if (type === 'atkinson') {
    const e = Float32Array.from(lum);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x, v = e[i], b = v >= 0.5 ? 1 : 0;
      bits[i] = b;
      const err = (v - b) / 8;
      const add = (dx, dy) => {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < cols && yy < rows) e[yy * cols + xx] += err;
      };
      add(1, 0); add(2, 0); add(-1, 1); add(0, 1); add(1, 1); add(0, 2);
    }
    return bits;
  }
  if (type === 'bayer') {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      bits[i] = lum[i] > BAYER4[(y & 3) * 4 + (x & 3)] ? 1 : 0;
    }
    return bits;
  }
  // pattern: per 4x4 tile, pick a line orientation that follows local edges
  const tx = Math.ceil(cols / 4), ty = Math.ceil(rows / 4);
  const tile = new Float32Array(tx * ty);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) tile[(y >> 2) * tx + (x >> 2)] += lum[y * cols + x] / 16;
  const T = (x, y) => tile[Math.min(ty - 1, Math.max(0, y)) * tx + Math.min(tx - 1, Math.max(0, x))];
  const choice = new Int8Array(tx * ty);
  for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
    const gx = T(x + 1, y - 1) + 2 * T(x + 1, y) + T(x + 1, y + 1) - T(x - 1, y - 1) - 2 * T(x - 1, y) - T(x - 1, y + 1);
    const gy = T(x - 1, y + 1) + 2 * T(x, y + 1) + T(x + 1, y + 1) - T(x - 1, y - 1) - 2 * T(x, y - 1) - T(x + 1, y - 1);
    if (Math.hypot(gx, gy) < 0.25) { choice[y * tx + x] = -1; continue; } // flat → dots
    // edge runs perpendicular to the gradient
    let a = Math.atan2(gy, gx) + Math.PI / 2;
    a = ((a % Math.PI) + Math.PI) % Math.PI;
    choice[y * tx + x] = [0, 3, 2, 1][Math.round(a / (Math.PI / 4)) % 4];
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x, c = choice[(y >> 2) * tx + (x >> 2)];
    const m = c < 0 ? BAYER4 : PATTERNS[c];
    bits[i] = lum[i] > m[(y & 3) * 4 + (x & 3)] ? 1 : 0;
  }
  return bits;
}

// ---------- CRT television ----------

let crtTime = 0; // seconds; frozen while paused so a saved image matches the preview
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Repeatable pseudo-random value in 0..1. */
function hash(n) {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

const FALL_CYCLE = 10; // seconds; each cycle holds at most one falling band

/** The band falling at this moment (positions are fractions of the height), or null. */
function fallingBand(time, g) {
  const c = Math.floor(time / FALL_CYCLE);
  if (g === 0 || hash(c) > 0.35 + 0.65 * g) return null; // skipped more often at low settings
  const duration = 5 + hash(c + 0.1) * 2.5;
  const start = hash(c + 0.2) * (FALL_CYCLE - duration);
  const p = (time - c * FALL_CYCLE - start) / duration;
  if (p < 0 || p > 1) return null;
  const half = 0.04 + hash(c + 0.3) * 0.05;
  return { pos: -half + p * (1 + 2 * half), half, lean: hash(c + 0.4) < 0.5 ? -1 : 1 };
}

/** Horizontal shift and disturbance strength (0..1) of every row. */
function rowDisturbance(cols, rows, time, g) {
  // per-row horizontal displacement: gentle wobble plus a hair of line jitter
  const shift = new Float32Array(rows), tear = new Float32Array(rows);
  const tick = Math.floor(time * 24);
  for (let y = 0; y < rows; y++) {
    shift[y] = cols * g * (Math.sin((y / rows) * 19 + time * 3) * 0.004 + (hash(y + tick * 7.7) - 0.5) * 0.004);
  }
  // now and then, one band of disturbance drifts slowly from top to bottom
  const fall = fallingBand(time, g);
  if (fall) {
    const first = Math.max(0, Math.floor((fall.pos - fall.half) * rows));
    const last = Math.min(rows, Math.ceil((fall.pos + fall.half) * rows));
    for (let y = first; y < last; y++) {
      const d = ((y + 0.5) / rows - fall.pos) / fall.half; // -1..1 across the band
      const e = Math.max(0, 1 - d * d);                    // soft upper and lower edges
      shift[y] += cols * e * (fall.lean * (0.03 + 0.09 * g) + (hash(y * 1.7 + tick * 3.1) - 0.5) * (0.015 + 0.05 * g));
      tear[y] = e;
    }
  }
  return { shift, tear };
}

/** Signal dropout: fine bright flecks in one row, denser inside the falling band. */
function addFlecks(o, y, cols, g, strength) {
  const flecks = g * (0.25 + strength * 5);
  for (let n = Math.floor(flecks + Math.random()); n > 0; n--) {
    const x0 = Math.floor(Math.random() * cols);
    const len = 1 + Math.random() * cols * 0.025;
    for (let x = x0; x < Math.min(cols, x0 + len); x++) {
      const i = (y * cols + x) * 4, a = 85 * (1 - (x - x0) / len);
      o[i] += a; o[i + 1] += a; o[i + 2] += a;
    }
  }
}

/** Bends, tears and colour-shifts the picture. Returns new ImageData of the same size. */
function crtSignal(img, cols, rows) {
  const s = img.data, res = new ImageData(cols, rows), o = res.data;
  const g = state.glitch / 100, time = crtTime;
  const tint = state.color === 'color';

  const { shift, tear } = rowDisturbance(cols, rows, time, g);

  const bar = ((time * 0.1) % 1.3) - 0.15; // slow rolling bright band
  for (let y = 0; y < rows; y++) {
    const ny = ((y + 0.5) / rows) * 2 - 1;
    const roll = 1 + 0.1 * Math.max(0, 1 - Math.abs((y / rows - bar) / 0.12));
    const split = cols * (0.002 + 0.006 * g + tear[y] * 0.015 * g);
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      o[i + 3] = 255;
      // bulging glass: scaled so the corners land exactly on the picture's corners (no black gaps)
      const nx = ((x + 0.5) / cols) * 2 - 1;
      const u = nx * (1 + 0.045 * ny * ny) / 1.045, v = ny * (1 + 0.06 * nx * nx) / 1.06;
      const row = Math.min(rows - 1, Math.floor((v + 1) * 0.5 * rows)) * cols;
      const sx = (u + 1) * 0.5 * cols + shift[y];
      const at = (q) => (row + (q < 0 ? 0 : q >= cols ? cols - 1 : Math.floor(q))) * 4;
      let r = s[at(sx + split)], gr = s[at(sx) + 1], b = s[at(sx - split) + 2];
      if (tint) { // saturated phosphors with lifted, blue-green shadows
        const l = 0.299 * r + 0.587 * gr + 0.114 * b;
        r = (l + (r - l) * 1.3) * 0.96 + 4;
        gr = (l + (gr - l) * 1.3) * 0.97 + 11;
        b = (l + (b - l) * 1.3) * 0.95 + 18;
      }
      o[i] = r * roll; o[i + 1] = gr * roll; o[i + 2] = b * roll;
    }
    addFlecks(o, y, cols, g, tear[y]);
  }
  return res;
}

/** Draws the signal in `small` as a glowing tube: bloom, scanlines, RGB phosphors, vignette. */
function drawTube(ctx, W, H, rows) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, W, H);

  // bloom: add a tiny, smoothly enlarged copy back on top (needs no canvas blur support)
  glowCanvas.width = Math.max(1, Math.round(small.width / 10));
  glowCanvas.height = Math.max(1, Math.round(small.height / 6));
  gctx.imageSmoothingQuality = 'high';
  gctx.drawImage(small, 0, 0, glowCanvas.width, glowCanvas.height);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.55;
  ctx.drawImage(glowCanvas, 0, 0, W, H);
  ctx.globalAlpha = 1;

  ctx.globalCompositeOperation = 'multiply';
  const lh = H / rows;
  ctx.fillStyle = 'rgb(105,105,115)';
  for (let y = 0; y < rows; y++) ctx.fillRect(0, (y + 0.6) * lh, W, lh * 0.4);

  const stripe = Math.max(1, Math.round(lh / 3));
  maskCanvas.width = stripe * 3; maskCanvas.height = 1;
  ['rgb(255,185,185)', 'rgb(185,255,185)', 'rgb(185,185,255)'].forEach((c, i) => {
    mctx.fillStyle = c; mctx.fillRect(i * stripe, 0, stripe, 1);
  });
  ctx.fillStyle = ctx.createPattern(maskCanvas, 'repeat');
  ctx.fillRect(0, 0, W, H);

  const R = Math.hypot(W, H) / 2;
  const v = ctx.createRadialGradient(W / 2, H / 2, R * 0.45, W / 2, H / 2, R);
  v.addColorStop(0, '#fff'); v.addColorStop(1, '#777');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// ---------- 8mm video camcorder ----------

/** Box blur of a cols x rows plane, along rows or (vertical) down columns. */
function boxBlur(src, cols, rows, radius, vertical) {
  if (radius < 1) return src;
  const res = new Float32Array(src.length), n = radius * 2 + 1;
  if (vertical) {
    // running sum of whole rows: walks memory in order, much faster than column by column
    const sum = new Float32Array(cols);
    const row = (y) => Math.min(rows - 1, Math.max(0, y)) * cols;
    for (let k = -radius; k <= radius; k++) for (let x = 0, i = row(k); x < cols; x++) sum[x] += src[i + x];
    for (let y = 0; y < rows; y++) {
      const at = y * cols, add = row(y + radius + 1), drop = row(y - radius);
      for (let x = 0; x < cols; x++) { res[at + x] = sum[x] / n; sum[x] += src[add + x] - src[drop + x]; }
    }
    return res;
  }
  for (let y = 0; y < rows; y++) {
    const first = y * cols, last = first + cols - 1;
    let sum = 0;
    for (let i = first - radius; i <= first + radius; i++) sum += src[i < first ? first : i > last ? last : i];
    for (let i = first; i <= last; i++) {
      res[i] = sum / n;
      const add = i + radius + 1, drop = i - radius;
      sum += src[add > last ? last : add] - src[drop < first ? first : drop];
    }
  }
  return res;
}

/** Soft picture, smeared late-arriving colour, faded blacks and tape wear. */
function tapeSignal(img, cols, rows) {
  const s = img.data, count = cols * rows;
  const res = new ImageData(cols, rows), o = res.data;
  const g = state.glitch / 100, tint = state.color === 'color';

  // split into brightness and two colour-difference planes, as the tape records them
  let Y = new Float32Array(count), U = new Float32Array(count), V = new Float32Array(count);
  for (let j = 0, i = 0; j < count; j++, i += 4) {
    const l = 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2];
    Y[j] = l; U[j] = s[i + 2] - l; V[j] = s[i] - l;
  }
  const soft = Math.round(state.size / 6), smear = 3 + Math.round(state.size / 4);
  Y = boxBlur(boxBlur(Y, cols, rows, soft, false), cols, rows, Math.round(soft * 0.7), true);
  Y = boxBlur(boxBlur(Y, cols, rows, soft, false), cols, rows, Math.round(soft * 0.7), true);
  const wide = boxBlur(Y, cols, rows, soft + 1, false); // for the camcorder's edge halo
  const smearPlane = (p) => boxBlur(boxBlur(boxBlur(p, cols, rows, smear, false), cols, rows, smear, false), cols, rows, 2, true);
  U = smearPlane(U); V = smearPlane(V);

  const { shift, tear } = rowDisturbance(cols, rows, crtTime, g);
  const headRows = Math.max(1, Math.round(rows * 0.014)); // head-switching noise at the very bottom
  const late = Math.round(smear * 0.6);
  const blot = 6; // width of a colour-noise blotch
  let nu = new Float32Array(Math.ceil(cols / blot) + 1), nv = new Float32Array(nu.length);
  for (let y = 0; y < rows; y++) {
    if (tint && y % 3 === 0) for (let k = 0; k < nu.length; k++) { nu[k] = (Math.random() - 0.5) * 14; nv[k] = (Math.random() - 0.5) * 14; }
    const fromBottom = rows - y;
    let dx = shift[y];
    if (fromBottom <= headRows) dx += cols * 0.09 * (1 - (fromBottom - 1) / headRows) + (Math.random() - 0.5) * cols * 0.02;
    const row = y * cols;
    for (let x = 0; x < cols; x++) {
      const xs = Math.min(cols - 1, Math.max(0, Math.floor(x + dx)));
      const xc = Math.max(0, xs - late); // colour lags behind brightness
      let l = Y[row + xs]; l += (l - wide[row + xs]) * 0.4;
      l += (Math.random() - 0.5) * (9 + tear[y] * 40);
      const f = x / blot, k = Math.floor(f), w = f - k;
      let u = U[row + xc] * 0.9, v = V[row + xc] * 0.9;
      if (tint) { u += nu[k] * (1 - w) + nu[k + 1] * w; v += nv[k] * (1 - w) + nv[k + 1] * w; }
      l = 20 + l * 0.9; // faded blacks
      let r = l + v, gr = l - 0.509 * v - 0.194 * u, b = l + u;
      if (tint) { r += 7; gr -= 1; b += 1; } // slightly warm, magenta cast
      const i = (row + x) * 4;
      o[i] = r; o[i + 1] = gr; o[i + 2] = b; o[i + 3] = 255;
    }
    addFlecks(o, y, cols, g * 0.6, tear[y]);
  }
  return res;
}

// ---------- thermal paper print ----------

/** Smooth repeatable 2-D noise, 0..1. Fixed to the paper, so it doesn't flicker between frames. */
function paperNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi, wx = fx * fx * (3 - 2 * fx), wy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash(a + b * 57.31);
  const top = h(xi, yi) * (1 - wx) + h(xi + 1, yi) * wx;
  const low = h(xi, yi + 1) * (1 - wx) + h(xi + 1, yi + 1) * wx;
  return top * (1 - wy) + low * wy;
}

/** Turns brightness into burnt dots on heat-sensitive paper, with uneven printing. Writes into img. */
function thermalPrint(img, lum, cols, rows) {
  const d = img.data, wear = state.wear / 100;
  const duo = state.color === 'duo', mono = state.color === 'mono';
  const ink = duo ? hexToRgb(state.c1) : mono ? [20, 20, 20] : [44, 42, 54];           // never quite black
  const paper = duo ? hexToRgb(state.c2) : mono ? [250, 250, 250] : [242, 239, 230];

  // the print head heats unevenly from line to line
  const heat = new Float32Array(rows), skipped = new Uint8Array(cols);
  for (let y = 0; y < rows; y++) {
    heat[y] = wear * ((paperNoise(y * 0.13, 3) - 0.4) * 0.22 + (hash(y + 0.5) - 0.5) * 0.1);
    if (hash(y * 3.3 + 9) < 0.035 * wear) heat[y] += 0.35 * wear; // paper-feed slip: a pale line
  }
  // clogged elements leave thin white streaks down the paper
  for (let x = 0; x < cols; x++) skipped[x] = hash(x * 2.7 + 41) < 0.02 * wear ? 1 : 0;

  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const j = y * cols + x;
    lum[j] = (lum[j] - 0.5) * 1.15 + 0.54 + heat[y];
  }
  const bits = dither(lum, cols, rows, 'atkinson');

  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const j = y * cols + x, i = j * 4;
    let a = 0; // ink strength of this dot
    if (!bits[j]) {
      a = 1 - wear * (0.1 + 0.75 * Math.max(0, paperNoise(x * 0.025, y * 0.018 + 7) - 0.35)) - hash(j * 0.37) * 0.12;
      if (skipped[x]) a *= paperNoise(x, y * 0.03) < 0.75 ? 0.08 : 0.7;
    }
    const grain = duo ? 0 : (hash(j * 0.71 + 5) - 0.5) * 7;
    for (let k = 0; k < 3; k++) d[i + k] = paper[k] + (ink[k] - paper[k]) * a + grain;
    d[i + 3] = 255;
  }
}

/** Draws the print in `small` with slightly bled dots and the gentle shading of curled paper. */
function drawPrint(ctx, W, H) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.45;
  ctx.drawImage(small, 0, 0, W, H);
  ctx.globalAlpha = 1;
  if (state.color === 'color') {
    ctx.globalCompositeOperation = 'multiply';
    const curl = ctx.createLinearGradient(0, 0, W, 0);
    for (const [at, c] of [[0, '#d9d6cf'], [0.12, '#fbfaf7'], [0.5, '#fff'], [0.85, '#f8f6f1'], [1, '#dedbd3']]) curl.addColorStop(at, c);
    ctx.fillStyle = curl;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

// ---------- rendering ----------

function sourceSize() {
  if (!source) return null;
  const el = source.el;
  const w = el.videoWidth || el.naturalWidth || el.width;
  const h = el.videoHeight || el.naturalHeight || el.height;
  return w && h ? [w, h] : null;
}

// Part of the source that is shown and saved: [x, y, width, height], centred.
// 'fit' = the camera fills the display (opened files stay whole), 'full' = everything,
// otherwise a ratio such as '4:3', turned to match the display (camera) or the file.
let stageW = 0, stageH = 0; // room for the picture on the LCD, in CSS pixels
function cropRect() {
  const size = sourceSize();
  if (!size) return null;
  const [w, h] = size, camera = source.kind === 'camera';
  let ratio = w / h;
  if (state.aspect === 'fit') {
    if (camera && stageW > 0 && stageH > 0) ratio = stageW / stageH;
  } else if (state.aspect !== 'full') {
    const [a, b] = state.aspect.split(':').map(Number);
    const upright = camera ? stageH > stageW : h > w;
    ratio = upright ? b / a : a / b;
  }
  const cw = Math.min(w, h * ratio), ch = Math.min(h, w / ratio);
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}

function fit(w, h, max) {
  const s = Math.min(1, max / Math.max(w, h));
  return [Math.round(w * s), Math.round(h * s)];
}

/** Draws the filtered source into ctx at W x H. */
function render(ctx, W, H) {
  const [sx, sy, sw, sh] = cropRect();
  // cell size is defined relative to a 1000px-wide frame so preview and export match
  const unit = (state.size * W) / 1000;
  let cols, rows;
  if (state.mode === 'none' || state.mode === 'blur') { cols = W; rows = H; }
  else if (state.mode === 'pixel') { cols = Math.max(1, Math.round(W / unit)); rows = Math.max(1, Math.round(H / unit)); }
  else if (state.mode === 'bit') { const dot = unit / 2; cols = Math.max(1, Math.round(W / dot)); rows = Math.max(1, Math.round(H / dot)); }
  else if (state.mode === 'thermal') {
    const dot = ((1 + state.size / 6) * W) / 1000;
    cols = Math.max(1, Math.round(W / dot)); rows = Math.max(1, Math.round(H / dot));
  }
  else if (state.mode === 'tape') {
    // fixed, low tape resolution whatever the output size or orientation
    const k = Math.min(1, Math.sqrt(130000 / (W * H)));
    cols = Math.max(1, Math.round(W * k)); rows = Math.max(1, Math.round(H * k));
  }
  else if (state.mode === 'crt') {
    const line = ((2 + state.size / 4) * W) / 1000; // scanline pitch
    cols = Math.max(1, Math.round(W / (line / 2))); rows = Math.max(1, Math.round(H / line));
  }
  else { cols = Math.max(1, Math.round(W / (unit * ASCII_ASPECT))); rows = Math.max(1, Math.round(H / unit)); }

  // Blur mode: size slider = radius (relative to a 1000px-wide frame)
  let src = source.el, srcX = sx, srcY = sy, srcW = sw, srcH = sh;
  if (state.mode === 'blur') {
    const radius = (state.size * W) / 1000;
    // Surround the frame with mirrored copies so the blur sees real pixels past the edges
    // instead of transparency; then blur and keep only the centre.
    const p = Math.min(Math.ceil(radius * 3), W, H);
    if (padCanvas.width !== W + 2 * p || padCanvas.height !== H + 2 * p) { padCanvas.width = W + 2 * p; padCanvas.height = H + 2 * p; }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const fx = dx ? -1 : 1, fy = dy ? -1 : 1;
      pctx.setTransform(fx, 0, 0, fy, p + dx * W + (fx < 0 ? W : 0), p + dy * H + (fy < 0 ? H : 0));
      pctx.drawImage(source.el, sx, sy, sw, sh, 0, 0, W, H);
    }
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    if (blurCanvas.width !== W || blurCanvas.height !== H) { blurCanvas.width = W; blurCanvas.height = H; }
    bctx.filter = `blur(${radius}px)`;
    bctx.drawImage(padCanvas, -p, -p);
    bctx.filter = 'none';
    src = blurCanvas; srcX = srcY = 0; srcW = W; srcH = H;
  }

  small.width = cols; small.height = rows;
  sctx.save();
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  if (source.mirror) { sctx.translate(cols, 0); sctx.scale(-1, 1); }
  sctx.drawImage(src, srcX, srcY, srcW, srcH, 0, 0, cols, rows);
  sctx.restore();

  const img = sctx.getImageData(0, 0, cols, rows);
  const lum = processPixels(img.data, cols * rows, buildParams());

  if (state.mode === 'bit') {
    const bits = dither(lum, cols, rows, state.dither);
    const d = img.data;
    // カラー: 明部=元の色 / モノクロ: 白黒 / 2色: 暗・明の指定色
    const dark = state.color === 'duo' ? hexToRgb(state.c1) : [0, 0, 0];
    const light = state.color === 'duo' ? hexToRgb(state.c2) : state.color === 'mono' ? [255, 255, 255] : null;
    for (let j = 0, i = 0; j < bits.length; j++, i += 4) {
      if (bits[j]) { if (light) { d[i] = light[0]; d[i + 1] = light[1]; d[i + 2] = light[2]; } }
      else { d[i] = dark[0]; d[i + 1] = dark[1]; d[i + 2] = dark[2]; }
      d[i + 3] = 255;
    }
  }

  if (state.mode === 'thermal') {
    thermalPrint(img, lum, cols, rows);
    sctx.putImageData(img, 0, 0);
    drawPrint(ctx, W, H);
    return;
  }

  if (state.mode === 'tape') {
    sctx.putImageData(tapeSignal(img, cols, rows), 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, W, H);
    return;
  }

  if (state.mode === 'crt') {
    sctx.putImageData(crtSignal(img, cols, rows), 0, 0);
    drawTube(ctx, W, H, rows);
    return;
  }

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
  const analog = state.mode === 'crt' || state.mode === 'tape';
  // analog noise and glitches keep moving even on a still image
  const animated = source.kind !== 'image' || (analog && !reducedMotion.matches);
  const live = animated && !paused;
  if (!live && !dirty) return;
  const crop = cropRect();
  if (!crop) return;
  const [W, H] = fit(crop[2], crop[3], PREVIEW_MAX);
  out.classList.toggle('fill', source.kind === 'camera' && state.aspect === 'fit');
  if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
  if (live) crtTime = performance.now() / 1000;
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
      // 4:3 uses more of a phone's sensor than 16:9, so cropping to the display loses less
      video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
  } catch (e) {
    showHint('hint.camError', ' ' + e.message);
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
    img.onload = () => { source = { kind: 'image', el: img, mirror: false }; setPaused(false); showHint(null); };
    img.onerror = () => showHint('hint.badImage');
    img.src = url;
  }
  showHint(null);
}

let hintMsg = null; // [i18n key, extra text]
function showHint(key, extra = '') {
  hintMsg = key ? [key, extra] : null;
  renderHint();
}
function renderHint() {
  const h = $('#hint');
  h.hidden = !hintMsg;
  if (hintMsg) h.textContent = t(hintMsg[0]) + hintMsg[1];
}

function setPaused(p) {
  paused = p;
  if (source && source.el === video) p ? video.pause() : video.play().catch(() => {});
  $('#btnPause').dataset.i18n = p ? 'btn.play' : 'btn.pause';
  renderStatus();
  applyI18n(currentLang);
  dirty = true;
}

// ---------- save ----------

async function save() {
  const crop = cropRect();
  if (!crop) return;
  const [W, H] = fit(crop[2], crop[3], EXPORT_MAX);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  render(c.getContext('2d'), W, H);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const name = `weirdcam-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`;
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

// ---------- filter dial ----------

const MODES = ['none', 'pixel', 'ascii', 'bit', 'blur', 'crt', 'tape', 'thermal'];
const STEP = 360 / MODES.length;
let dialAngle = 0;    // keeps counting past 360 so the knob never spins back the long way
let stripPos = null, stripMoving = false;
let dialDrag = null;  // { last, moved } while a finger or mouse is turning the knob

MODES.forEach((m) => {
  const b = document.createElement('button');
  b.dataset.mode = m;
  b.dataset.i18n = 'mode.' + m;
  b.tabIndex = -1; // the knob itself is the keyboard control
  $('#strip').append(b);
});

function renderDial() {
  const i = MODES.indexOf(state.mode);
  if (!dialDrag) dialAngle += ((i * STEP - dialAngle + 180) % 360 + 360) % 360 - 180; // shortest way round
  $('#knob').style.transform = `rotate(${dialAngle}deg)`;
  const d = $('#dial');
  d.setAttribute('aria-valuemax', MODES.length);
  d.setAttribute('aria-valuenow', i + 1);
  d.setAttribute('aria-valuetext', t('mode.' + state.mode));
  document.querySelectorAll('#strip button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.mode));
  if (!stripMoving) { stripMoving = true; moveStrip(); }
}

// filter names on the LCD: an endless strip that follows the knob, current one in the middle
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function moveStrip() {
  const target = dialAngle / STEP, n = MODES.length;
  stripPos = stripPos === null || calm.matches ? target : stripPos + (target - stripPos) * 0.28;
  if (Math.abs(target - stripPos) < 0.004) stripPos = target;
  [...$('#strip').children].forEach((b, i) => {
    const d = ((((i - stripPos + n / 2) % n) + n) % n) - n / 2; // slots away from the middle
    b.style.setProperty('--d', d); // style.css slides it sideways or up and down
  });
  stripMoving = stripPos !== target;
  if (stripMoving) requestAnimationFrame(moveStrip);
}

function renderStatus() {
  $('#pauseMark').hidden = !paused;
}

function setMode(m) {
  if (m === state.mode) return;
  state.mode = m;
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); // a small click where the phone supports it
  syncUI();
}
const turn = (n) => setMode(MODES[(MODES.indexOf(state.mode) + n + MODES.length) % MODES.length]);

const pointerAngle = (e) => {
  const r = $('#dial').getBoundingClientRect();
  return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI;
};
$('#dial').addEventListener('pointerdown', (e) => {
  if (e.button) return;
  $('#dial').setPointerCapture(e.pointerId);
  $('#dial').classList.add('turning');
  dialDrag = { last: pointerAngle(e), moved: 0 };
});
$('#dial').addEventListener('pointermove', (e) => {
  if (!dialDrag) return;
  const now = pointerAngle(e);
  const delta = ((now - dialDrag.last + 540) % 360) - 180;
  dialDrag.last = now;
  dialDrag.moved += Math.abs(delta);
  dialAngle += delta;
  const i = ((Math.round(dialAngle / STEP) % MODES.length) + MODES.length) % MODES.length;
  if (MODES[i] !== state.mode) setMode(MODES[i]);
  else renderDial();
});
function endDial(e) {
  if (!dialDrag) return;
  const tapped = e.type === 'pointerup' && dialDrag.moved < 6;
  dialDrag = null;
  $('#dial').classList.remove('turning');
  if (tapped) turn(1);
  renderDial(); // settle into the nearest notch
}
$('#dial').addEventListener('pointerup', endDial);
$('#dial').addEventListener('pointercancel', endDial);

let wheelSum = 0, wheelAt = 0;
$('#dialWrap').addEventListener('wheel', (e) => {
  e.preventDefault();
  const now = performance.now();
  if (now - wheelAt < 110) return; // one notch at a time, even with trackpad momentum
  wheelSum += e.deltaY || e.deltaX;
  if (Math.abs(wheelSum) >= 30) { turn(Math.sign(wheelSum)); wheelSum = 0; wheelAt = now; }
}, { passive: false });
$('#dial').addEventListener('keydown', (e) => {
  const n = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (n) { e.preventDefault(); turn(n); }
  else if (e.key === 'Home') { e.preventDefault(); setMode(MODES[0]); }
  else if (e.key === 'End') { e.preventDefault(); setMode(MODES[MODES.length - 1]); }
});
$('#strip').addEventListener('click', (e) => { if (e.target.dataset.mode) setMode(e.target.dataset.mode); });

const sliders = ['size', 'brightness', 'contrast', 'saturation', 'hue', 'noise', 'glitch', 'wear'];

function syncUI() {
  for (const id of sliders) {
    $('#' + id).value = state[id];
    $('#' + id + 'Val').textContent = state[id];
  }
  for (const id of ['c1', 'c2', 'bg', 'charset', 'dither', 'aspect']) $('#' + id).value = state[id];
  $('#ditherRow').hidden = state.mode !== 'bit';
  const analog = state.mode === 'crt' || state.mode === 'tape';
  $('#glitchRow').hidden = !analog;
  $('#wearRow').hidden = state.mode !== 'thermal';
  out.classList.toggle('smooth', analog || state.mode === 'thermal');
  $('#invert').checked = state.invert;
  $('#colorNoise').checked = state.colorNoise;
  renderDial();
  renderStatus();
  document.querySelectorAll('#colorSeg button').forEach((b) => b.classList.toggle('on', b.dataset.color === state.color));
  $('#charsetRow').hidden = state.mode !== 'ascii';
  $('#bgRow').hidden = state.mode !== 'ascii';
  $('#duoColors').hidden = state.color !== 'duo';
  $('#size').disabled = state.mode === 'none';
  $('#sizeLabel').dataset.i18n = state.mode === 'blur' || state.mode === 'tape' ? 'blurStrength' : state.mode === 'crt' ? 'scanlines' : 'size';
  $('#sizeLabel').textContent = t($('#sizeLabel').dataset.i18n);
  dirty = true;
  try { localStorage.setItem('ascii-cam', JSON.stringify(state)); } catch {}
}

for (const id of sliders) $('#' + id).addEventListener('input', (e) => { state[id] = +e.target.value; syncUI(); });
for (const id of ['c1', 'c2', 'bg', 'charset', 'dither', 'aspect']) $('#' + id).addEventListener('input', (e) => { state[id] = e.target.value; syncUI(); });
for (const id of ['invert', 'colorNoise']) $('#' + id).addEventListener('change', (e) => { state[id] = e.target.checked; syncUI(); });
$('#colorSeg').addEventListener('click', (e) => { if (e.target.dataset.color) { state.color = e.target.dataset.color; syncUI(); } });
$('#btnReset').addEventListener('click', () => { Object.assign(state, DEFAULTS); syncUI(); });

// one camera key: starts the camera, or swaps front/back when it is already running
$('#btnCamera').addEventListener('click', () => {
  if (stream) facing = facing === 'user' ? 'environment' : 'user';
  startCamera();
});
$('#btnOpen').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); }
});
$('#btnPause').addEventListener('click', () => setPaused(!paused));
$('#btnShutter').addEventListener('click', save);

// settings: hidden until the key is pressed, then shown in tabs on a window inside the LCD
const panelOpen = () => $('#device').classList.contains('open');
function togglePanel(open) {
  $('#device').classList.toggle('open', open); // style.css slides the window in and out
  $('#panel').inert = !open;
  $('#btnPanel').setAttribute('aria-expanded', open);
}
function closePanel() {
  togglePanel(false);
  $('#btnPanel').focus({ preventScroll: true });
}
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === name);
    b.setAttribute('aria-selected', b.dataset.tab === name);
  });
  document.querySelectorAll('.page').forEach((p) => { p.hidden = p.dataset.page !== name; });
}
showTab('filter');
$('#tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) showTab(e.target.dataset.tab); });
$('#btnPanel').addEventListener('click', () => {
  togglePanel(!panelOpen());
  if (panelOpen()) $('#tabs .on').focus({ preventScroll: true });
});
$('#btnClose').addEventListener('click', closePanel);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && panelOpen()) closePanel();
});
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

// language (kept separately from filter settings so Reset doesn't change it)
function setLang(code) {
  applyI18n(code);
  $('#lang').value = currentLang;
  syncUI();
  renderHint();
  try { localStorage.setItem('ascii-cam-lang', currentLang); } catch {}
}
for (const l of LANGS) $('#lang').add(new Option(l.name, l.code));
$('#lang').addEventListener('change', (e) => setLang(e.target.value));

try { Object.assign(state, JSON.parse(localStorage.getItem('ascii-cam')) || {}); } catch {}
state.hue = 0; // a leftover hue shift makes the camera look broken, so every launch starts neutral
let savedLang = null;
try { savedLang = localStorage.getItem('ascii-cam-lang'); } catch {}
setLang(savedLang || 'en');
new ResizeObserver(([e]) => {
  stageW = e.contentRect.width; stageH = e.contentRect.height;
  dirty = true;
}).observe($('#stage'));

if (navigator.mediaDevices?.getUserMedia) startCamera();
else showHint('hint.noCamera');
