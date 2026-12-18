import { viz } from 'viz';
import { R, alongRay, tone } from '../../lib/sky/index.mjs';
import { verticalDrag } from '../../lib/drag/index.mjs';

// The picture is laid along the sunlight: rays run left to right, and the
// Earth's curve rises to meet them in the middle. Heights are stretched about
// twenty times. Each ray is coloured by the light still left in it, from
// lib/sky: air scatters blue out of it first, ozone takes some green and red.
const svg = 'http://www.w3.org/2000/svg';
const $ = (/** @type {string} */ id) => /** @type {SVGElement} */ (document.querySelector(`#${id}`));
/** @param {string} name @param {Record<string, string | number>} attrs @param {Element} parent */
function add(name, attrs, parent) {
  const element = document.createElementNS(svg, name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  parent.append(element);
  return element;
}

const FAR = 1100, PER_KM = 4.4;   // km to each side of the lowest point; px per km of height
const px = (/** @type {number} */ along) => 250 + along * 250 / FAR;
const py = (/** @type {number} */ height) => 296 - height * PER_KM;
/** Height above the rays' lowest ground, of a point `above` km over the ground. @param {number} along @param {number} above */
const surface = (along, above = 0) => Math.sqrt((R + above) ** 2 - along * along) - R;
const light = [0, 0, 0];
const colour = (/** @type {number} */ height, /** @type {number} */ along) => {
  alongRay(height, along, light);
  return `rgb(${tone(light, 1).map(Math.round).join(',')})`;
};

/** A curve `above` km over the ground, closed along the bottom. @param {number} above */
function hill(above) {
  const points = [];
  for (let along = -FAR; along <= FAR; along += 25) points.push(`${px(along)} ${py(surface(along, above))}`);
  return `M ${points.join(' L ')} L 500 380 L 0 380 Z`;
}
for (const above of [50, 40, 32, 26, 20, 16, 12, 9, 6, 4, 2]) add('path', { class: 'air', d: hill(above) }, $('air'));
$('earth').setAttribute('d', hill(0));
$('shadow').setAttribute('d', `M ${px(0)} ${py(0)} L 500 ${py(0)} L 500 380 L ${px(0)} 380 Z`);

/** Colours a gradient along a ray. @param {Element} gradient @param {number} height */
function shade(gradient, height) {
  gradient.replaceChildren();
  for (let k = 0; k <= 24; k++) add('stop', { offset: k / 24, 'stop-color': colour(height, (k / 24 * 2 - 1) * FAR) }, gradient);
}
const gradient = (/** @type {string} */ id) => add('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 0, x2: 500, y1: 0, y2: 0 }, $('gradients'));

// The rays that stay; those aimed below the edge end on the ground.
[-15, -8, 4, 11, 19, 28, 38, 49, 61].forEach((height, index) => {
  shade(gradient(`g${index}`), height);
  const end = height < 0 ? px(-Math.sqrt(R * R - (R + height) ** 2)) : 488;
  add('line', { class: 'ray', x1: 0, x2: end, y1: py(height), y2: py(height), stroke: `url(#g${index})` }, $('rays'));
});
// What arrives on the far side, by height: the colours of the band, bottom to top.
for (let height = -19; height < 68; height++) {
  add('rect', { x: 488, width: 12, y: py(height + 1), height: PER_KM + 0.5, fill: height < 0 ? '#05070f' : colour(height + 0.5, FAR) }, $('strip'));
}

const chosen = gradient('chosen');
$('ray').setAttribute('stroke', 'url(#chosen)');
const names = ['red', 'green', 'blue'], fills = ['#d9412b', '#3f9b4b', '#3b6fd4'];
const BASE = 330, FULL = 270;
const bars = names.map((name, index) => {
  const x = 532 + index * 36;
  add('rect', { class: 'track', x, y: BASE - FULL, width: 26, height: FULL }, $('bars'));
  add('text', { class: 'name', x: x + 13, y: BASE + 16 }, $('bars')).textContent = name;
  return { bar: add('rect', { x, width: 26, fill: fills[index] }, $('bars')), percent: add('text', { class: 'percent', x: x + 13 }, $('bars')) };
});

verticalDrag(/** @type {SVGSVGElement} */ ($('plot')), [/** @type {SVGGElement} */ ($('handle'))], {
  units: PER_KM, min: 0, max: 60,
  value: () => Number(viz.values.height),
  move: (_, height) => viz.set({ height }),
});

viz.subscribe(values => {
  const height = Number(values.height), y = py(height);
  shade(chosen, height);
  $('ray').setAttribute('y1', String(y));
  $('ray').setAttribute('y2', String(y));
  $('handle').setAttribute('transform', `translate(54 ${y})`);
  $('handle').setAttribute('aria-valuenow', String(height));
  $('value').textContent = String(height);
  $('unit').setAttribute('y', String(y - 15));
  const columns = alongRay(height, FAR, light);
  light.forEach((left, index) => {
    const { bar, percent } = bars[index], tall = left * FULL;
    bar.setAttribute('y', String(BASE - tall));
    bar.setAttribute('height', String(tall));
    percent.setAttribute('y', String(BASE - tall - 6));
    percent.textContent = left < 0.005 ? '0%' : `${Math.round(left * 100)}%`;
  });
  /** @type {HTMLOutputElement} */ (document.querySelector('#crossed')).value = columns < 10 ? columns.toFixed(1) : String(Math.round(columns));
});
