import { viz } from 'viz';
import { R, TOP, alongRay, ambient, density, radiance, sunlight, tone } from '../../lib/sky/index.mjs';

// Two separate pictures of one evening, each in its own box. Above: the sky opposite the sunset, as the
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

/** A standing figure with its feet at (x, y), `tall` px high. @param {number} x @param {number} y @param {number} tall */
function person(x, y, tall) {
  const u = tall / 10;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [colour, extra] of [['rgba(9, 12, 24, 0.7)', 2.4], ['#fff', 0]]) {
    ctx.strokeStyle = ctx.fillStyle = String(colour);
    ctx.lineWidth = 1.25 * u + Number(extra);
    ctx.beginPath();
    ctx.moveTo(x - 1.6 * u, y - 0.4 * u); ctx.lineTo(x, y - 4.2 * u); ctx.lineTo(x + 1.6 * u, y - 0.4 * u); // legs
    ctx.moveTo(x, y - 4.2 * u); ctx.lineTo(x, y - 7 * u);                                                 // body
    ctx.moveTo(x - 2.2 * u, y - 4.6 * u); ctx.lineTo(x, y - 6.6 * u); ctx.lineTo(x + 2.2 * u, y - 4.6 * u); // arms
    ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y - 8.7 * u, 1.5 * u + Number(extra) / 2, 0, 2 * Math.PI); ctx.fill();   // head
  }
}

/** @param {string} text @param {number} x @param {number} y @param {CanvasTextAlign} [align] @param {boolean} [title] */
function label(text, x, y, align = 'left', title = false) {
  ctx.font = `${title ? '650 ' : ''}${Math.max(10, Math.min(13, h / 28))}px system-ui, sans-serif`;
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
  const gap = Math.max(8, Math.min(14, h / 30)), corner = 6, skyH = Math.round((h - gap) * 0.46), sideY = skyH + gap, sideH = h - sideY;
  ctx.clearRect(0, 0, w, h);

  // The sky opposite the sunset. The eye adapts to the brightest part of it.
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, w, skyH, corner); ctx.clip();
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
  label('what you see', 8, 12, 'left', true);
  ctx.restore();

  // The side view. Straight lines stay straight when heights are stretched.
  const sx = w / (EAST - WEST), sy = sideH / (UP - LOW);
  const px = (/** @type {number} */ x) => (x - WEST) * sx, py = (/** @type {number} */ z) => sideY + (UP - z) * sy;
  const d = below * rad, sunX = -Math.cos(d), sunZ = -Math.sin(d);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, sideY, w, sideH, corner); ctx.clip();
  raster(0, sideY, w, sideH, Math.max(60, Math.round(w / 3)), Math.max(30, Math.round(sideH / 3)), (u, v) => {
    const x = WEST + u * (EAST - WEST), z = UP - v * (UP - LOW), r = Math.hypot(x, R + z), height = Math.max(0, r - R);
    if (height > TOP) return SPACE;
    sunlight(height, (x * sunX + (R + z) * sunZ) / r, out);
    // Thinner air scatters less, so it fades into space.
    const thin = 0.8 * density(height) ** 0.12 * Math.min(1, (TOP - height) / 30);
    return tone(out.map((v, c) => v + SKYLIGHT[c]), 1).map((v, c) => SPACE[c] + (v - SPACE[c]) * thin);
  });

  // The sun, far off to the left in the direction you would have to look to
  // see it: once it has set, the Earth's bulge is in the way.
  const sunR = Math.max(9, Math.min(22, sideH / 12)), sunAt = WEST + sunR * 1.5 / sx, sunPx = px(sunAt), sunPy = py(sunAt * Math.tan(d));
  const glow = ctx.createRadialGradient(sunPx, sunPy, sunR * 0.6, sunPx, sunPy, sunR * 3.2);
  glow.addColorStop(0, 'rgba(255, 236, 150, 0.75)');
  glow.addColorStop(1, 'rgba(255, 236, 150, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(sunPx, sunPy, sunR * 3.2, 0, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = '#fff3b8';
  ctx.beginPath(); ctx.arc(sunPx, sunPy, sunR, 0, 2 * Math.PI); ctx.fill();

  // The ground, drawn sharp over the coarse picture.
  ctx.fillStyle = css(GROUND);
  ctx.beginPath(); ctx.moveTo(0, h);
  for (let x = WEST; x <= EAST; x += 20) ctx.lineTo(px(x), py(Math.sqrt(R * R - x * x) - R));
  ctx.lineTo(w, h); ctx.fill();

  // Its light: parallel rays, each named by the lowest height it passes the
  // ground at (below zero: it hits the ground). A ray dims and reddens as it
  // crosses air, and the last ones to clear the bulge edge the shadow.
  const cosD = Math.cos(d), sinD = Math.sin(d);
  ctx.lineCap = 'butt';
  ctx.lineWidth = Math.max(1.5, Math.min(2.5, sideH / 110));
  for (const graze of [-60, -40, -20, 4, 12, 24, 40, 60, 84, 112, 144, 180]) {
    // `along` is km along the ray past its lowest point.
    const at = (/** @type {number} */ along) => [px(along * cosD - (R + graze) * sinD), py((R + graze) * cosD + along * sinD - R)];
    const start = (WEST + (R + graze) * sinD) / cosD;
    const end = Math.min((EAST + (R + graze) * sinD) / cosD, graze < 0 ? -Math.sqrt(R * R - (R + graze) ** 2) : Infinity);
    if (end <= start) continue;
    const [x0, y0] = at(start), [x1, y1] = at(end), shade = ctx.createLinearGradient(x0, y0, x1, y1);
    const ink = (/** @type {number} */ along) => {
      alongRay(graze, along, out);
      const left = Math.max(...out) ** 0.4; // a spent ray fades out
      return `rgba(${tone(out, 1).map((v, c) => Math.round(Math.max(v, 60) * [1, 0.95, 0.72][c])).join(',')},${left.toFixed(3)})`;
    };
    for (let k = 0; k <= 20; k++) shade.addColorStop(k / 20, ink(start + (end - start) * k / 20));
    ctx.strokeStyle = shade;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    // An arrowhead a little way in, and one where the ray ends on the ground.
    const turn = Math.atan2(y1 - y0, x1 - x0), size = ctx.lineWidth * 3.2;
    for (const along of graze < 0 ? [end] : [start + 330, start + 1150]) {
      if (along > end) continue;
      const [ax, ay] = at(along);
      ctx.fillStyle = ink(along);
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(turn);
      ctx.beginPath(); ctx.moveTo(size * 0.4, 0); ctx.lineTo(-size, -size * 0.6); ctx.lineTo(-size, size * 0.6); ctx.fill();
      ctx.restore();
    }
  }
  label('from the side', 8, sideY + 12, 'left', true);

  // Your line of sight, as far as the air goes.
  const e = look * rad, reach = -R * Math.sin(e) + Math.sqrt((R * Math.sin(e)) ** 2 - R * R + (R + TOP) ** 2);
  const endX = Math.min(reach * Math.cos(e), EAST), endZ = endX * Math.tan(e);
  const tall = Math.max(16, Math.min(30, sideH / 9)), eye = py(0) - tall * 0.87; // the line starts at your head
  ctx.lineCap = 'round';
  for (const [colour, width] of [['rgba(9, 12, 24, 0.6)', 5], ['#fff', 2.5]]) {
    ctx.strokeStyle = String(colour); ctx.lineWidth = Number(width);
    ctx.beginPath(); ctx.moveTo(px(0), eye); ctx.lineTo(px(endX), eye + py(endZ) - py(0)); ctx.stroke();
  }
  person(px(0), py(0), tall);
  label('you', px(0), py(0) + 12, 'center');
  if (below > 0.4) label('Earth’s shadow', px(EAST) - 8, py(-R * (1 - Math.cos(EAST / R))) - 12, 'right');
  ctx.restore();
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
