import { expect, test } from 'vitest';
import { alongRay, ambient, radiance, sunlight } from './index.mjs';

test('sunlight that grazes the ground comes out dim and red, high rays stay white', () => {
  const low = [0, 0, 0], high = [0, 0, 0];
  const crossed = alongRay(8, 1100, low);
  alongRay(60, 1100, high);
  expect(low[0]).toBeGreaterThan(5 * low[1]);
  expect(low[1]).toBeGreaterThan(5 * low[2]);
  expect(crossed).toBeGreaterThan(20);
  expect(Math.min(...high)).toBeGreaterThan(0.95);
  expect(alongRay(150, 500, high)).toBe(0);
  expect(high).toEqual([1, 1, 1]);
});

test('the Earth blocks the sun for air behind its edge', () => {
  const out = [0, 0, 0];
  sunlight(5, Math.cos(100 * Math.PI / 180), out);
  expect(Math.max(...out)).toBeLessThan(1e-6);
});

test('after sunset a blue band lies under a red one opposite the sun', () => {
  const amb = ambient(3), at = (/** @type {number} */ up) => {
    const e = up * Math.PI / 180;
    return radiance(Math.cos(e), 0, Math.sin(e), 3, amb, [0, 0, 0]);
  };
  const band = at(3), belt = at(10);
  expect(band[2]).toBeGreaterThan(band[0]);
  expect(belt[0]).toBeGreaterThan(belt[2]);
  expect(belt[0]).toBeGreaterThan(5 * band[0]);
});
