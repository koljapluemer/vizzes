import { viz } from 'viz';
import { R, TOP, ambient, density, radiance, sunlight, tone } from '../../lib/sky/index.mjs';

// Two pictures of one evening. Above: the sky opposite the sunset, as the
// model in lib/sky paints it. Below: the same air from the side, heights
// stretched, coloured by the sunlight that still reaches it.
const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#scene'));
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
const small = document.createElement('canvas');
const smallCtx = /** @type {CanvasRenderingContext2D} */ (small.getContext('2d'));

const WIDE = 50, HIGH = 32;        // the sky panel: ± degrees across, degrees up
const WEST = -1000, EAST = 800;    // the side view, km from you
const LOW = -84, UP = 84;          // and km above your horizon plane
const SPACE = [9, 12, 24], GROUND = [26, 30, 27];
// Shadowed air is lit only by the rest of the sky; the side view shows that as a fixed dim blue.
const SKYLIGHT = [0.02, 0.035, 0.09];
const rad = Math.PI / 180;
const css = (/** @type {number[]} */ c) => `rgb(${c.map(Math.round).join(',')})`;

let w = 0, h = 0;

/** Paints `paint(u, v)` (fractions across and down) into a box, on a coarse grid that is then smoothed. */
function raster(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ bw, /** @type {number} */ bh, /** @type {number} */ cols, /** @type {number} */ rows, /** @type {(u: number, v: number) => number[]} */ paint) {
  small.width = cols; small.height = rows;
  const img = smallCtx.createImageData(cols, rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const c = paint((i + 0.5) / cols, (j + 0.5) / rows), o = 4 * (j * cols + i);
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
  }
  smallCtx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, x, y, bw, bh);
}

/** @param {string} text @param {number} x @param {number} y @param {CanvasTextAlign} [align] */
function label(text, x, y, align = 'left') {
  ctx.font = `${Math.max(10, Math.min(13, h / 28))}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(9, 12, 24, 0.55)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x, y);
}

function draw() {
  if (!w || !h) return;
  const below = Number(viz.values.sun), look = Number(viz.values.look);
  const gap = 4, skyH = Math.round((h - gap) * 0.46), sideY = skyH + gap, sideH = h - sideY;
  ctx.clearRect(0, 0, w, h);

  // The sky opposite the sunset. The eye adapts to the brightest part of it.
  const amb = ambient(below), out = [0, 0, 0];
  let white = 0;
  for (const e of [3, 10, 20, 32]) white = Math.max(white, ...radiance(Math.cos(e * rad), 0, Math.sin(e * rad), below, amb, out));
  white *= 1.3 * Math.max(1, 0.012 / white) ** 0.3; // … but not fully: dusk looks dimmer
  const horizon = skyH * 0.88, cols = 36, rows = 44;
  /** @type {number[][]} */
  const column = [];
  for (let j = 0; j < rows; j++) {
    const e = (1 - (j + 0.5) / rows) * HIGH * rad;
    for (let i = 0; i < cols; i++) {
      const az = (i + 0.5) / cols * WIDE * rad;
      radiance(Math.cos(e) * Math.cos(az), Math.cos(e) * Math.sin(az), Math.sin(e), below, amb, out);
      column.push(tone(out, white));
    }
  }
  // Mirrored left and right of the point opposite the sun.
  raster(0, 0, w, horizon, 2 * cols, rows, (u, v) => {
    const i = Math.min(cols - 1, Math.floor(Math.abs(u - 0.5) * 2 * cols)), j = Math.min(rows - 1, Math.floor(v * rows));
    return column[j * cols + i];
  });
  const land = column[(rows - 1) * cols].map(v => v * 0.28);
  ctx.fillStyle = css(land);
  ctx.fillRect(0, horizon - 0.5, w, skyH - horizon + 0.5);

  // Where you look: a mark at that height in the sky.
  const lookY = horizon * (1 - look / HIGH);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  for (const [a, b] of [[0, 12], [w - 12, w], [w / 2 - 22, w / 2 - 7], [w / 2 + 7, w / 2 + 22]]) {
    ctx.beginPath(); ctx.moveTo(a, lookY); ctx.lineTo(b, lookY); ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(w / 2, lookY, 7, 0, 2 * Math.PI); ctx.stroke();
  label(`${look}°`, 16, lookY);
  label('opposite the sunset', w / 2, (horizon + skyH) / 2 + 0.5, 'center');

  // The side view. Straight lines stay straight when heights are stretched.
  const sx = w / (EAST - WEST), sy = sideH / (UP - LOW);
  const px = (/** @type {number} */ x) => (x - WEST) * sx, py = (/** @type {number} */ z) => sideY + (UP - z) * sy;
  const d = below * rad, sunX = -Math.cos(d), sunZ = -Math.sin(d);
  raster(0, sideY, w, sideH, Math.max(60, Math.round(w / 3)), Math.max(30, Math.round(sideH / 3)), (u, v) => {
    const x = WEST + u * (EAST - WEST), z = UP - v * (UP - LOW), r = Math.hypot(x, R + z), height = Math.max(0, r - R);
    if (height > TOP) return SPACE;
    sunlight(height, (x * sunX + (R + z) * sunZ) / r, out);
    // Thinner air scatters less, so it fades into space.
    const thin = density(height) ** 0.12 * Math.min(1, (TOP - height) / 30);
    return tone(out.map((v, c) => v + SKYLIGHT[c]), 1).map((v, c) => SPACE[c] + (v - SPACE[c]) * thin);
  });

  // The ground, drawn sharp over the coarse picture.
  ctx.save();
  ctx.beginPath(); ctx.rect(0, sideY, w, sideH); ctx.clip();
  ctx.fillStyle = css(GROUND);
  ctx.beginPath(); ctx.moveTo(0, h);
  for (let x = WEST; x <= EAST; x += 20) ctx.lineTo(px(x), py(Math.sqrt(R * R - x * x) - R));
  ctx.lineTo(w, h); ctx.fill();

  // Sunlight comes in from the left, rising by the angle the sun is below your horizon.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  for (let k = -2; k <= 4; k++) {
    const z0 = k * 40 - 10; // height where the ray crosses x = 0
    const from = WEST;
    let to = EAST;
    // Stop at the ground: solve |(x, R + z0 + x tan d)| = R for the far crossing.
    const t = Math.tan(d), a = 1 + t * t, b = 2 * (R + z0) * t, c = (R + z0) ** 2 - R * R, disc = b * b - 4 * a * c;
    if (disc > 0) {
      to = (-b - Math.sqrt(disc)) / (2 * a);
      if (to <= from) continue;
    }
    ctx.beginPath(); ctx.moveTo(px(from), py(z0 + from * t)); ctx.lineTo(px(to), py(z0 + to * t)); ctx.stroke();
  }
  label('sunlight →', 8, sideY + 12);

  // Your line of sight, as far as the air goes.
  const e = look * rad, reach = -R * Math.sin(e) + Math.sqrt((R * Math.sin(e)) ** 2 - R * R + (R + TOP) ** 2);
  const endX = Math.min(reach * Math.cos(e), EAST), endZ = endX * Math.tan(e);
  ctx.lineCap = 'round';
  for (const [colour, width] of [['rgba(9, 12, 24, 0.6)', 4.5], ['#fff', 2]]) {
    ctx.strokeStyle = String(colour); ctx.lineWidth = Number(width);
    ctx.beginPath(); ctx.moveTo(px(0), py(0)); ctx.lineTo(px(endX), py(endZ)); ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(px(0), py(0), 4, 0, 2 * Math.PI); ctx.fill();
  label('you', px(0), py(0) + 12, 'center');
  if (below > 0.4) label('Earth’s shadow', px(EAST) - 8, py(-R * (1 - Math.cos(EAST / R))) - 12, 'right');
  ctx.restore();

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, skyH, w, gap);
}

new ResizeObserver(() => {
  const box = canvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
  w = Math.round(box.width); h = Math.round(box.height);
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}).observe(canvas);

// Drag up and down, in either picture, to look higher or lower.
/** @type {{ id: number, y: number, look: number } | undefined} */
let drag;
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, y: event.clientY, look: Number(viz.values.look) };
});
canvas.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const perDegree = h * 0.46 * 0.88 / HIGH;
  viz.set({ look: Math.max(0, Math.min(30, drag.look + (drag.y - event.clientY) / perDegree)) });
});
canvas.addEventListener('lostpointercapture', () => { drag = undefined; });
canvas.addEventListener('keydown', event => {
  /** @type {Partial<Record<string, [string, number]>>} */
  const keys = { ArrowUp: ['look', 0.5], ArrowDown: ['look', -0.5], ArrowRight: ['sun', 0.25], ArrowLeft: ['sun', -0.25] };
  const step = keys[event.key];
  if (!step) return;
  event.preventDefault();
  const param = viz.params[step[0]];
  if (param.type !== 'number') return;
  viz.set({ [step[0]]: Math.max(param.min, Math.min(param.max, Number(viz.values[step[0]]) + step[1])) });
});

viz.subscribe(draw);
