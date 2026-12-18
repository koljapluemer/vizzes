import { viz } from 'viz';
import { R, TOP, ambient, density, radiance, sunlight, tone } from '../../lib/sky/index.mjs';

// Two separate pictures of one evening, each in its own box. Above: the sky opposite the sunset, as the
// model in lib/sky paints it. Below: the whole sun and the whole Earth from the side, sizes and
// distance not to scale, the air coloured by the sunlight that still reaches it.
const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('#scene'));
const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
const small = document.createElement('canvas');
const smallCtx = /** @type {CanvasRenderingContext2D} */ (small.getContext('2d'));

const WIDE = 50, HIGH = 32;        // the sky panel: ± degrees across, degrees up
const SKY_SHARE = 0.42;            // of the height, for the sky panel
// The side view measures in Earth radii from the Earth's centre, x away from
// the sun. Its air is drawn STRETCH times too thick, so that it shows.
const AIR = 0.6, STRETCH = AIR * R / TOP;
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
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = c[3] ?? 255;
  }
  smallCtx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, x, y, bw, bh);
}

/**
 * The sunlight at a point of the side view. The point stands for the real one
 * at the same height in the air whose sunray passes the ground at the same
 * height, both divided by STRETCH; so rays and the shadow's edge stay straight.
 * @param {number} x @param {number} z @param {number[]} out @returns {number} the real height, km
 */
function lightAt(x, z, out) {
  const height = Math.max(0, Math.hypot(x, z) - 1) * R / STRETCH, h = Math.min(TOP, height);
  const graze = (Math.abs(z) - 1) * R / STRETCH;
  const along = Math.sqrt(Math.max(0, (R + h) ** 2 - (R + graze) ** 2));
  sunlight(h, -Math.sign(x) * along / (R + h), out);
  return height;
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
  const gap = Math.max(8, Math.min(14, h / 30)), corner = 6, skyH = Math.round((h - gap) * SKY_SHARE), sideY = skyH + gap, sideH = h - sideY;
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

  // The side view: the sun on the left, the Earth on the right. The sun is drawn
  // wide enough for every ray that meets the air to leave from its disc.
  const unit = Math.min(sideH * 0.48, w / 5.1) / (1 + AIR); // px per Earth radius
  const sunR = 1.47 * unit, midY = sideY + sideH / 2;
  const spare = Math.max(0, w - 5.1 * (1 + AIR) * unit);
  const sunPx = sunR + 0.12 * unit + spare * 0.2, earthPx = w - (1.7 * (1 + AIR)) * unit - spare * 0.3;
  const px = (/** @type {number} */ x) => earthPx + x * unit, py = (/** @type {number} */ z) => midY - z * unit;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, sideY, w, sideH, corner); ctx.clip();
  ctx.fillStyle = css(SPACE);
  ctx.fillRect(0, sideY, w, sideH);

  const glow = ctx.createRadialGradient(sunPx, midY, sunR * 0.9, sunPx, midY, sunR * 1.5);
  glow.addColorStop(0, 'rgba(255, 214, 110, 0.5)');
  glow.addColorStop(1, 'rgba(255, 214, 110, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(sunPx, midY, sunR * 1.5, 0, 2 * Math.PI); ctx.fill();
  const disc = ctx.createRadialGradient(sunPx, midY, 0, sunPx, midY, sunR);
  disc.addColorStop(0, '#fff6cf');
  disc.addColorStop(0.75, '#ffe493');
  disc.addColorStop(1, '#ffcb5c');
  ctx.fillStyle = disc;
  ctx.beginPath(); ctx.arc(sunPx, midY, sunR, 0, 2 * Math.PI); ctx.fill();

  const box = 1 + AIR, grid = Math.max(80, Math.round(box * unit));
  raster(px(-box), py(box), 2 * box * unit, 2 * box * unit, grid, grid, (u, v) => {
    const height = lightAt((2 * u - 1) * box, (1 - 2 * v) * box, out);
    // Thinner air scatters less, so it fades into space.
    const thin = height > TOP ? 0 : 0.85 * density(height) ** 0.12 * Math.min(1, (TOP - height) / 30);
    return [...tone(out.map((v, c) => v + SKYLIGHT[c]), 1), 255 * thin];
  });

  // The ground, drawn sharp over the coarse air: day towards the sun, night away from it.
  const ground = ctx.createLinearGradient(px(-1), 0, px(0.1), 0);
  ground.addColorStop(0, '#5d8a72');
  ground.addColorStop(1, css(GROUND));
  ctx.fillStyle = ground;
  ctx.beginPath(); ctx.arc(px(0), py(0), unit, 0, 2 * Math.PI); ctx.fill();

  // Parallel rays from the sun's disc. Those that meet the ground end there;
  // the others dim and redden as they cross the air, and the last ones to
  // clear the ground edge the shadow.
  ctx.lineCap = 'butt';
  ctx.lineWidth = Math.max(1, Math.min(2, sideH / 200));
  const past = [5, 14, 26, 40].map(km => 1 + km * STRETCH / R);
  for (const z of [0, 0.3, 0.6, 0.86, ...past].flatMap(z => z ? [z, -z] : [z])) {
    const from = (sunPx - earthPx + Math.sqrt(sunR ** 2 - (z * unit) ** 2)) / unit;
    const hits = Math.abs(z) < 1, to = hits ? -Math.sqrt(1 - z * z) : (w - earthPx) / unit;
    const ink = (/** @type {number} */ x) => {
      lightAt(x, z, out);
      const left = Math.max(...out) ** 0.4; // a spent ray fades out
      return `rgba(${tone(out, 1).map((v, c) => Math.round(Math.max(v, 60) * [1, 0.92, 0.65][c])).join(',')},${left.toFixed(3)})`;
    };
    const shade = ctx.createLinearGradient(px(from), 0, px(to), 0);
    for (let k = 0; k <= 40; k++) shade.addColorStop(k / 40, ink(from + (to - from) * k / 40));
    ctx.strokeStyle = shade;
    ctx.beginPath(); ctx.moveTo(px(from), py(z)); ctx.lineTo(px(to), py(z)); ctx.stroke();
    const size = ctx.lineWidth * 3.2, tip = px(hits ? to : -0.75);
    ctx.fillStyle = ink(hits ? to : -0.75);
    ctx.beginPath(); ctx.moveTo(tip, py(z)); ctx.lineTo(tip - size * 1.4, py(z) - size * 0.6); ctx.lineTo(tip - size * 1.4, py(z) + size * 0.6); ctx.fill();
  }

  // You, as far past the sunset line as the sun is below your horizon, and
  // your line of sight, from where you stand to where the air ends.
  const d = below * rad, e = look * rad;
  const turn = Math.sign(d) * Math.acos(1 - STRETCH * (1 - Math.cos(d)));
  const reach = -R * Math.sin(e) + Math.sqrt((R * Math.sin(e)) ** 2 - R * R + (R + TOP) ** 2);
  const endZ = 1 + STRETCH * (Math.cos(d) - 1 + reach * Math.sin(e - d) / R);
  const endX = Math.sign(R * Math.sin(d) + reach * Math.cos(e - d)) * Math.sqrt(Math.max(0, box * box - endZ * endZ));
  const youX = Math.sin(turn), youZ = Math.cos(turn);
  ctx.lineCap = 'round';
  for (const [colour, width] of [['rgba(9, 12, 24, 0.6)', 4.5], ['#fff', 2]]) {
    ctx.strokeStyle = String(colour); ctx.lineWidth = Number(width);
    ctx.beginPath(); ctx.moveTo(px(youX), py(youZ)); ctx.lineTo(px(endX), py(endZ)); ctx.stroke();
  }
  ctx.save();
  ctx.translate(px(youX), py(youZ)); ctx.rotate(turn);
  person(0, 0, Math.max(11, Math.min(28, unit * 0.2)));
  ctx.restore();
  const inside = 1 - 12 / unit;
  label('you', px(youX * inside), py(youZ * inside), 'center');
  label('Earth’s shadow', w - 8, py(-0.65), 'right');
  label('from the side', w - 8, sideY + 12, 'right', true);
  label('not to scale', w - 8, sideY + sideH - 12, 'right');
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
  const perDegree = h * SKY_SHARE * 0.88 / HIGH;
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
