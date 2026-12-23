// A rough gauge of how well a model judges vizzes. A judge rates every viz three
// times, each time seeing only what that stage of making a viz would have:
// - topic: the titles alone;
// - insight: the titles and the insight sentences;
// - viz: one viz's title, insight and pictures at its defaults and presets.
// Writes judge/ratings/<model>.json and judge/index.html, a page with every
// viz's picture, insight and ratings, beside your own from judge/mine.yml if
// that exists. Run `npm run build` first. The judge is `claude -p`, run from an
// empty folder so that it sees nothing of this repository.
//
//   npm run judge                      every stage, with the default model
//   npm run judge -- --model opus      another judge; the page shows them side by side
//   npm run judge -- --stage viz mse   only that stage, only those vizzes
//   npm run judge -- --page            only write the page again
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { launch, serve } from './serve.mjs';
import { vizChecker } from './viz-check.mjs';

const root = new URL('../', import.meta.url);
const out = new URL('judge/', root);
const stages = /** @type {const} */ (['topic', 'insight', 'viz']);
const parallel = 6;
const maxShots = 5;
const shotSize = { width: 840, height: 540 };

const args = process.argv.slice(2);
/** @param {string} name */
const option = name => { const at = args.indexOf(name); return at < 0 ? undefined : args.splice(at, 2)[1]; };
const model = option('--model') ?? 'sonnet';
const onlyStage = option('--stage');
const pageOnly = args.includes('--page');
const only = args.filter(arg => !arg.startsWith('--'));

/** @type {import('../app/graph.ts').Graph} */
const graph = JSON.parse(await readFile(new URL('dist/graph.json', root), 'utf8'));
const all = /** @type {import('../app/graph.ts').VizNode[]} */ (graph.nodes.filter(node => node.kind === 'viz'));
const vizzes = all.filter(viz => !only.length || only.includes(viz.id));

const site = 'a site of small interactive visualizations that give visual intuition for science, maths and engineering. Each visualization shows one insight, a single sentence, to a curious adult.';
const scale = 'Rate from 1 to 3: 1 = poor, drop it; 2 = fine; 3 = good, clearly worth it. Use the whole scale: a rating that is always 2 or 3 is useless. Give one short sentence of reason.';
const rating = { type: 'object', properties: { score: { type: 'integer', minimum: 1, maximum: 3 }, reason: { type: 'string' } }, required: ['score', 'reason'] };
const listed = { type: 'object', properties: { ratings: { type: 'array', items: { ...rating, properties: { id: { type: 'string' }, ...rating.properties }, required: ['id', 'score', 'reason'] } } }, required: ['ratings'] };

/**
 * Asks the judge once and returns its structured answer.
 * @param {string} prompt @param {object} schema @param {string} cwd
 * @returns {Promise<any>}
 */
function ask(prompt, schema, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', ['-p', '--model', model, '--setting-sources', '', '--strict-mcp-config', '--tools', 'Read',
      '--no-session-persistence', '--output-format', 'json', '--json-schema', JSON.stringify(schema)], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', () => {
      try {
        const answer = JSON.parse(stdout).structured_output;
        if (!answer) throw new Error('no structured answer');
        resolve(answer);
      } catch (error) {
        reject(new Error(`${/** @type {Error} */ (error).message}: ${(stderr || stdout).slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pictures of each viz at its defaults and presets: judge/shots/<id>/<n>.png, with what each shows. */
async function shoot() {
  const { origin, close } = await serve();
  const browser = await launch();
  try {
    const { shoot } = await vizChecker(browser, origin);
    for (const viz of vizzes) {
      const folder = new URL(`shots/${viz.id}/`, out);
      await mkdir(folder, { recursive: true });
      const views = [{ label: 'Default values', values: {} }, ...viz.presets].slice(0, maxShots);
      for (const [n, view] of views.entries()) {
        const { picture } = await shoot(viz, `frames/${viz.id}.html`, view.values, shotSize);
        await writeFile(new URL(`${n}.png`, folder), picture);
      }
      await writeFile(new URL('views.json', folder), JSON.stringify(views.map(view => view.label)));
      process.stdout.write('.');
    }
    console.log(` pictures of ${vizzes.length} vizzes`);
  } finally {
    await browser.close();
    close();
  }
}

/**
 * The topic and insight stages: one call that sees the whole list, so the ratings are relative to it.
 * @param {'topic' | 'insight'} stage @param {string} cwd
 */
async function judgeList(stage, cwd) {
  const lines = vizzes.map(viz => stage === 'topic' ? `- ${viz.id}: ${viz.title}` : `- ${viz.id}: ${viz.title}. Insight: ${viz.insight}`);
  const task = stage === 'topic'
    ? 'Below are the topics of candidate visualizations, by title alone. Rate each topic: is it worth a visualization here? A good topic is one where seeing something makes it click, and which a curious person would want to understand.'
    : 'Below are candidate visualizations, each with the one insight it is to show. Rate each insight sentence, not the topic: a good insight is true, specific, not obvious, and something a picture can show. A poor one is vague, a definition, trivial, or not visual.';
  const answer = await ask(`You judge candidates for ${site}\n\n${task}\n\n${scale}\nAnswer for every id.\n\n${lines.join('\n')}`, listed, cwd);
  return Object.fromEntries(answer.ratings.map((/** @type {any} */ { id, score, reason }) => [id, { score, reason }]));
}

/** The viz stage: one call per viz, which reads its pictures. @param {import('../app/graph.ts').VizNode} viz @param {string} cwd */
async function judgeViz(viz, cwd) {
  const folder = new URL(`shots/${viz.id}/`, out);
  /** @type {string[]} */
  const views = JSON.parse(await readFile(new URL('views.json', folder), 'utf8'));
  const files = [];
  for (const [n, label] of views.entries()) {
    const file = join(cwd, `${viz.id}-${n}.png`);
    await writeFile(file, await readFile(new URL(`${n}.png`, folder)));
    files.push(`- ${file}: ${label}`);
  }
  const controls = Object.values(viz.params).map(param => param.label).join(', ') || 'none';
  return ask(`You judge a visualization for ${site}

Title: ${viz.title}
Insight it is to show: ${viz.insight}
Controls the viewer can change: ${controls}

Read these pictures of it, taken at different settings:
${files.join('\n')}

Rate the visualization, not the topic or the sentence: would a viewer who plays with it see the insight for themselves? A good one makes the insight visible in the picture and in how it changes. A poor one is cluttered or bare, shows something else, needs its text to be understood, or is only a labelled diagram.

${scale}`, rating, cwd);
}

/** Runs `job` over `items`, a few at a time. @template T @param {T[]} items @param {(item: T) => Promise<void>} job */
async function pool(items, job) {
  const queue = [...items];
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await job(item);
  }));
}

async function judge() {
  const file = new URL(`ratings/${model}.json`, out);
  /** @type {Record<string, Record<string, { score: number, reason: string }>>} */
  const ratings = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : {};
  const save = async () => {
    await mkdir(new URL('ratings/', out), { recursive: true });
    await writeFile(file, JSON.stringify(ratings, null, 2));
  };
  const cwd = await mkdtemp(join(tmpdir(), 'viz-judge-'));
  const wanted = stages.filter(stage => !onlyStage || stage === onlyStage);

  for (const stage of wanted) {
    if (stage === 'viz') continue;
    const answers = await judgeList(stage, cwd);
    for (const viz of vizzes) if (answers[viz.id]) (ratings[viz.id] ??= {})[stage] = answers[viz.id];
    await save();
    console.log(`${stage}: ${vizzes.filter(viz => answers[viz.id]).length} of ${vizzes.length} rated`);
  }
  if (wanted.includes('viz')) {
    await shoot();
    let failed = 0;
    await pool(vizzes, async viz => {
      try {
        (ratings[viz.id] ??= {}).viz = await judgeViz(viz, cwd);
        await save();
        process.stdout.write('.');
      } catch (error) {
        failed++;
        console.error(`\n✗ ${viz.id}: ${/** @type {Error} */ (error).message}`);
      }
    });
    console.log(` viz: ${vizzes.length - failed} of ${vizzes.length} rated`);
  }
}

/** Your own ratings, if judge/mine.yml exists: `<id>: [topic, insight, viz]` or `<id>: { topic: 2, viz: 1 }`. */
async function mine() {
  const file = new URL('mine.yml', out);
  if (!existsSync(file)) return undefined;
  /** @type {Record<string, any>} */
  const raw = parse(await readFile(file, 'utf8')) ?? {};
  return Object.fromEntries(Object.entries(raw).map(([id, value]) => [id, Object.fromEntries(stages
    .map((stage, n) => [stage, Array.isArray(value) ? value[n] : value?.[stage]])
    .filter(([, score]) => typeof score === 'number')
    .map(([stage, score]) => [stage, { score, reason: '' }]))]));
}

async function page() {
  const folder = new URL('ratings/', out);
  /** @type {Record<string, any>} */
  const judges = {};
  for (const file of existsSync(folder) ? (await readdir(folder)).sort() : []) {
    if (file.endsWith('.json')) judges[file.replace(/\.json$/, '')] = JSON.parse(await readFile(new URL(file, folder), 'utf8'));
  }
  const data = {
    vizzes: all.map(({ id, title, insight }) => ({ id, title, insight })),
    judges,
    mine: await mine(),
    stages,
  };
  const template = await readFile(new URL('scripts/judge.html', root), 'utf8');
  await mkdir(out, { recursive: true });
  await writeFile(new URL('index.html', out), template.replace('/*DATA*/null', JSON.stringify(data).replaceAll('<', '\\u003c')));
  console.log(`Page: ${new URL('index.html', out).pathname}`);
}

if (!pageOnly) await judge();
await page();
