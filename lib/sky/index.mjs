/**
 * A twilight sky in three colour channels (red, green, blue): sunlight dimmed
 * by the air it crosses, scattered once towards the eye, over a round Earth.
 */

// Lengths in km. Air thins by e every H; Rayleigh scattering per km at sea
// level for 680, 550 and 440 nm; ozone (Chappuis band, 300 DU) as a layer
// around 22 km that absorbs mostly green and red; a thin grey haze near the
// ground that only dims. No refraction, a point sun.
export const R = 6371, H = 8, TOP = 100;
export const BETA = [0.0058, 0.0135, 0.0331];
const OZONE = [0.0113, 0.0274, 0.0011], OZONE_AT = 22, OZONE_SD = 6;
const HAZE = 0.1, HAZE_H = 1.5;

/** Air density at height h, as a fraction of sea level. Carries on below ground, which makes the Earth opaque. @param {number} h */
export const density = h => Math.exp(-Math.max(h, -160) / H);
/** Haze at height h, per km of a column that adds up to 1. @param {number} h */
const haze = h => Math.exp(-Math.max(h, -30) / HAZE_H) / HAZE_H;
/** Ozone at height h, per km of a column that adds up to 1. @param {number} h */
const ozone = h => Math.exp(-((h - OZONE_AT) ** 2) / (2 * OZONE_SD ** 2)) / (OZONE_SD * Math.sqrt(2 * Math.PI));

// Columns of air (km of sea-level air), of ozone and of haze from a point towards the
// sun, tabulated by the point's height and the sun's zenith angle there.
const CHI0 = 75, CHI_STEP = 0.2, CHIS = Math.round((115 - CHI0) / CHI_STEP) + 1, HS = TOP + 1;
/** @type {Float64Array | undefined} */ let airColumn;
/** @type {Float64Array | undefined} */ let ozoneColumn;
/** @type {Float64Array | undefined} */ let hazeColumn;

function tabulate() {
  const air = new Float64Array(CHIS * HS), oz = new Float64Array(CHIS * HS), hz = new Float64Array(CHIS * HS), STEPS = 64;
  for (let i = 0; i < CHIS; i++) {
    const chi = (CHI0 + i * CHI_STEP) * Math.PI / 180, mu = Math.cos(chi);
    for (let j = 0; j < HS; j++) {
      const r = R + j;
      // Where the ray leaves the top of the air: r² + 2 r μ t + t² = (R + TOP)².
      const end = -r * mu + Math.sqrt(r * r * mu * mu - r * r + (R + TOP) ** 2), dt = end / STEPS;
      let a = 0, o = 0, z = 0;
      for (let k = 0; k < STEPS; k++) {
        const t = (k + 0.5) * dt, h = Math.sqrt(r * r + 2 * r * mu * t + t * t) - R;
        a += density(h); o += ozone(h); z += haze(h);
      }
      air[i * HS + j] = a * dt; oz[i * HS + j] = o * dt; hz[i * HS + j] = z * dt;
    }
  }
  airColumn = air; ozoneColumn = oz; hazeColumn = hz;
}

/**
 * How much of the sun's light reaches a point, per channel, 0 to 1. Returns
 * the air the light has crossed, in columns of air straight up from the ground.
 * @param {number} h height in km
 * @param {number} cosChi cosine of the sun's zenith angle at the point
 * @param {number[]} out receives red, green, blue
 */
export function sunlight(h, cosChi, out) {
  if (!airColumn) tabulate();
  const air = /** @type {Float64Array} */ (airColumn), oz = /** @type {Float64Array} */ (ozoneColumn), hz = /** @type {Float64Array} */ (hazeColumn);
  const chi = Math.acos(Math.max(-1, Math.min(1, cosChi))) * 180 / Math.PI;
  const x = Math.max(0, Math.min(CHIS - 1.001, (chi - CHI0) / CHI_STEP)), y = Math.max(0, Math.min(HS - 1.001, h));
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, at = i * HS + j;
  const mix = (/** @type {Float64Array} */ t) => (t[at] * (1 - fy) + t[at + 1] * fy) * (1 - fx) + (t[at + HS] * (1 - fy) + t[at + HS + 1] * fy) * fx;
  const a = mix(air), o = mix(oz), z = HAZE * mix(hz);
  for (let c = 0; c < 3; c++) out[c] = Math.exp(-BETA[c] * a - OZONE[c] * o - z);
  return a / H;
}

/**
 * How much of the sun's light is left on a straight ray that passes the
 * ground at `graze` km, after `along` km past its lowest point (negative:
 * before it), and the air it has crossed, in columns of air straight up.
 * @param {number} graze @param {number} along @param {number[]} out
 */
export function alongRay(graze, along, out) {
  const b = R + graze, reach = Math.sqrt(Math.max(0, (R + TOP) ** 2 - b * b)); // 0 for a ray above the air
  if (along <= -reach || graze >= TOP) { out[0] = out[1] = out[2] = 1; return 0; }
  const x = Math.min(along, reach), r = Math.hypot(b, x);
  return sunlight(r - R, -x / r, out);
}

const sun = [0, 0, 0], scratch = [0, 0, 0];

/**
 * The light from one direction of the sky, for someone on the ground: x points
 * away from the sun along the ground, z up. `ambient` is light the air gets
 * from the rest of the sky, which is all that lights the Earth's shadow.
 * @param {number} vx @param {number} vy @param {number} vz a unit vector, vz ≥ 0
 * @param {number} depression degrees the sun is below the horizon
 * @param {number[]} ambient per channel
 * @param {number[]} out receives red, green, blue
 */
export function radiance(vx, vy, vz, depression, ambient, out) {
  const d = depression * Math.PI / 180;
  sun[0] = -Math.cos(d); sun[2] = -Math.sin(d);
  const phase = 0.75 * (1 + (vx * sun[0] + vz * sun[2]) ** 2);
  const end = -R * vz + Math.sqrt(R * R * vz * vz - R * R + (R + TOP) ** 2), STEPS = 72;
  let seen = 0, oz = 0, hz = 0, last = 0;
  out[0] = out[1] = out[2] = 0;
  for (let k = 0; k < STEPS; k++) {
    // Short steps near the eye, where the air is densest along low sight lines.
    const edge = end * ((k + 1) / STEPS) ** 2, t = (edge + last) / 2, dt = edge - last;
    last = edge;
    const px = t * vx, pz = R + t * vz, r = Math.sqrt(px * px + t * vy * t * vy + pz * pz), h = r - R;
    const rho = density(h), o = ozone(h), z = HAZE * haze(h);
    seen += rho * dt / 2; oz += o * dt / 2; hz += z * dt / 2;
    sunlight(h, (px * sun[0] + pz * sun[2]) / r, scratch);
    for (let c = 0; c < 3; c++) out[c] += BETA[c] * rho * dt * (scratch[c] * phase + ambient[c]) * Math.exp(-BETA[c] * seen - OZONE[c] * oz - hz);
    seen += rho * dt / 2; oz += o * dt / 2; hz += z * dt / 2;
  }
  return out;
}

const NONE = [0, 0, 0];

/**
 * Light the air gets from the rest of the sky at this depression: a rough
 * second scattering, the mean of the once-scattered sky in a few directions.
 * @param {number} depression @returns {number[]}
 */
export function ambient(depression) {
  const sum = [0, 0, 0], out = [0, 0, 0], low = 30 * Math.PI / 180, c = Math.cos(low), s = Math.sin(low);
  const looks = [[0, 0, 1, 2], [-c, 0, s, 1], [c, 0, s, 1], [0, c, s, 2]];
  for (const [x, y, z, weight] of looks) {
    radiance(x, y, z, depression, NONE, out);
    for (let k = 0; k < 3; k++) sum[k] += out[k] * weight / 6;
  }
  return sum.map(v => v * 0.5);
}

/**
 * A screen colour for an amount of light, as the eye adapted to `white` sees it.
 * @param {number[]} light @param {number} white the light that comes out nearly white
 * @returns {number[]} red, green, blue from 0 to 255
 */
export function tone(light, white) {
  return light.map(v => 255 * (1 - Math.exp(-2.2 * v / white)) ** (1 / 2.2));
}
