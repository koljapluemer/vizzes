// Loads the built site in headless Chromium and checks every viz with
// scripts/viz-check.mjs: it starts, is still until touched, stays within the
// text budget, each parameter changes it, and it survives every parameter
// extreme, choice and preset.
// Then checks the host: on the map and on a viz's page, form → frame, frame → form
// and the address; enlarging in place; old addresses; the index and every
// question's page.
// Run `npm run build` first. `npm run smoke -- mse bezier` checks only those vizzes.
import { readFile } from 'node:fs/promises';
import { launch, serve } from './serve.mjs';
import { vizChecker } from './viz-check.mjs';

const { questionSteps, questionView } = await import('../app/graph.ts');

const dist = new URL('../dist/', import.meta.url);
const { origin, close } = await serve();

/** @type {import('../app/graph.ts').Graph} */
const graph = JSON.parse(await readFile(new URL('graph.json', dist), 'utf8'));
const only = process.argv.slice(2);
const vizzes = graph.nodes.filter(node => node.kind === 'viz' && (!only.length || only.includes(node.id)));

const browser = await launch();
/** @type {string[]} */
const failures = [];
try {
  const { page, check } = await vizChecker(browser, origin);
  for (const viz of vizzes) {
    if (viz.kind !== 'viz') continue;
    const { problems } = await check(viz, `frames/${viz.id}.html`);
    if (problems.length) failures.push(`${viz.id}: ${problems.join('; ')}`);
    console.log(`${problems.length ? '✗' : '✓'} ${viz.id}`);
  }

  if (!only.length || only.includes('host')) {
    const problems = await checkHost(page);
    if (problems.length) failures.push(`host: ${problems.join('; ')}`);
    console.log(`${problems.length ? '✗' : '✓'} host`);
  }
} finally {
  await browser.close();
  close();
}

if (failures.length) {
  console.error(`\n${failures.length} failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}

/**
 * The host passes form changes to the frame, frame changes to the form, and
 * enlarges a node without reloading its frame. Uses the mse viz.
 * @param {import('playwright-core').Page} page
 */
async function checkHost(page) {
  const problems = [];
  await page.goto(`${origin}/map/#/n/mse?a=4`);
  const node = page.locator('.react-flow__node[data-id="mse"]');
  await node.waitFor();
  const iframe = node.locator('iframe');
  await iframe.waitFor();
  const frame = page.frameLocator('.react-flow__node[data-id="mse"] iframe');
  const handleA = frame.locator('.handle text').first();
  await page.waitForTimeout(500);
  if (await handleA.textContent() !== '4') problems.push('the route did not set a = 4');

  await node.locator('input[name="mse-a"]').fill('9');
  await page.waitForTimeout(200);
  if (await handleA.textContent() !== '9') problems.push('a form change did not reach the frame');
  if (!page.url().includes('a=9')) problems.push('a form change did not reach the address');

  await frame.locator('body').evaluate(() => /** @type {any} */ (window).viz.set({ a: 2 }));
  await page.waitForTimeout(200);
  if (await node.locator('input[name="mse-a"]').inputValue() !== '2') problems.push('a frame change did not reach the form');

  await iframe.evaluate(element => { /** @type {any} */ (element).marked = true; });
  await node.getByRole('button', { name: 'Enlarge' }).click();
  await page.waitForTimeout(300);
  const full = await page.evaluate(() => document.fullscreenElement?.closest('.react-flow__node')?.getAttribute('data-id'));
  if (full !== 'mse') problems.push('enlarging did not put the node in fullscreen');
  if (!await iframe.evaluate(element => /** @type {any} */ (element).marked === true)) problems.push('enlarging replaced the frame');
  const heights = await node.locator('form label').evaluateAll(fields => fields.map(field => field.getBoundingClientRect().height));
  if (!heights.length || heights.some(height => height > 80)) problems.push('the enlarged form stretches its fields');
  if (await page.evaluate(() => !!document.fullscreenElement)) await page.evaluate(() => document.exitFullscreen());

  // A docked form shows long labels in full.
  await page.goto(`${origin}/v/error-tilt/`);
  const labels = page.locator('.viz-page form label > span');
  await labels.first().waitFor();
  if (await labels.evaluateAll(spans => spans.some(span => span.scrollWidth > span.clientWidth))) problems.push('a docked form cuts off a label');

  // One viz's page keeps its values in ?a=.
  await page.goto(`${origin}/v/mse/?a=4`);
  const pageFrame = page.frameLocator('.viz-page iframe');
  const pageHandle = pageFrame.locator('.handle text').first();
  await pageHandle.waitFor();
  await page.waitForTimeout(300);
  if (await pageHandle.textContent() !== '4') problems.push('/v/mse/?a=4 did not set a = 4');
  await page.locator('input[name="mse-a"]').fill('7');
  await page.waitForTimeout(200);
  if (await pageHandle.textContent() !== '7') problems.push('on the viz page, a form change did not reach the frame');
  if (new URL(page.url()).search !== '?a=7') problems.push('on the viz page, a form change did not reach the address');
  await pageFrame.locator('body').evaluate(() => /** @type {any} */ (window).viz.set({ a: 3 }));
  await page.waitForTimeout(200);
  if (await page.locator('input[name="mse-a"]').inputValue() !== '3') problems.push('on the viz page, a frame change did not reach the form');

  // Addresses from before the site had pages.
  await page.goto(`${origin}/#/v/mse?a=5`);
  await page.waitForURL(url => url.pathname === '/v/mse/');
  if (new URL(page.url()).search !== '?a=5') problems.push('#/v/mse?a=5 did not go to /v/mse/?a=5');
  await page.goto(`${origin}/#/n/mse`);
  await page.waitForURL(url => url.pathname === '/map/');

  // The index lists every question, and each question's page draws its graph or its steps.
  const questions = graph.nodes.filter(node => node.kind === 'question');
  await page.goto(`${origin}/`);
  for (const question of questions) {
    const card = page.locator(`a[href="/q/${question.id}/"]`);
    if (!await card.count()) {
      problems.push(`the index does not link ${question.id}`);
      continue;
    }
    const image = card.locator('img');
    await image.scrollIntoViewIfNeeded();
    if (!await image.evaluate(element => /** @type {HTMLImageElement} */ (element).decode().then(() => true, () => false))) {
      problems.push(`the index has no picture of ${question.id}'s graph`);
    }
  }
  for (const question of questions) {
    await page.goto(`${origin}/q/${question.id}/`);
    if (await page.locator('h1').textContent() !== question.title) problems.push(`/q/${question.id}/ has the wrong h1`);
    // A question told in steps: each step mounts its viz as it scrolls into view,
    // and steps far away let theirs go.
    const steps = questionSteps(graph, question.id);
    if (steps.length) {
      for (const [index, { viz }] of steps.entries()) {
        const step = page.locator(`#step-${index + 1}`);
        await step.scrollIntoViewIfNeeded();
        try {
          await step.locator(`iframe[title="${viz.title}"]`).waitFor({ timeout: 5000 });
        } catch {
          problems.push(`/q/${question.id}/ does not mount step ${index + 1}, ${viz.id}`);
        }
      }
      const live = await page.locator('.steps iframe').count();
      if (steps.length > 4 && live > 4) problems.push(`/q/${question.id}/ keeps ${live} frames alive at its last step`);
      continue;
    }
    // Its answers in full; the question itself is the heading, not a node.
    for (const answer of questionView(graph, question.id).answers) {
      try {
        await page.locator(`.react-flow__node[data-id="${answer.id}"]:not(.near)`).waitFor({ timeout: 5000 });
      } catch {
        problems.push(`/q/${question.id}/ does not draw its answer ${answer.id}`);
      }
    }
  }
  return problems;
}
