// The tools of the explore loop, in which agents browse the web for something
// worth seeing, write a viz for it as a draft, and blind judges rate each stage
// before the next begins: the topic before the insight, the insight before the
// viz. One run lives in explore/runs/<run>/, and every judgement is a line of
// explore/ledger.jsonl. Judges are `claude -p` from an empty folder: they see
// only what this file hands them. explore/ is not committed.
//
//   node scripts/explore.mjs topics <run>    rate runs/<run>/topics.json: [{ title, about }]
//   node scripts/explore.mjs insights <run>  rate runs/<run>/insights.json: { title, about, candidates: [{ insight }] }
//   node scripts/explore.mjs new <run>       start a draft from runs/<run>/brief.json: { title, insight, notes, id? }
//   node scripts/explore.mjs write <run>     check runs/<run>/work/viz.* as a new attempt of the draft
//   node scripts/explore.mjs shots <run>     pictures of the draft at its defaults and presets
//   node scripts/explore.mjs judge <run>     a blind viewer guesses the insight from the pictures, then a judge rates the viz
//   node scripts/explore.mjs page            write explore/index.html
//   node scripts/explore.mjs site [ids]      the site's own vizzes through the viz judges, for the page of `npm run judge`
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChecker } from './draft-check.mjs';
import { files as vizFiles } from './draft.mjs';
import { callTool } from './mcp/tools.mjs';

const root = new URL('../', import.meta.url);
const out = new URL('explore/', root);
const model = process.env.EXPLORE_JUDGE ?? 'opus';
const [command, run] = process.argv.slice(2);
const folder = new URL(`runs/${run}/`, out);

const site = 'a site of small interactive visualizations that give visual intuition for science, maths and engineering. Each visualization shows one insight, a single sentence, to a curious adult; the viewer changes a few controls and sees the insight for themselves.';
const ranked = 'Also rank the candidates against each other, 1 for the best, with no ties.';
const scale = 'Rate from 1 to 3: 1 = poor, drop it; 2 = fine, but nobody would miss it; 3 = good, clearly worth making. Be strict: most candidates anywhere are a 2, and a 3 must be earned. Give one or two short sentences of reason.';
const rated = { type: 'object', properties: { ratings: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, score: { type: 'integer', minimum: 1, maximum: 3 }, rank: { type: 'integer', minimum: 1 }, reason: { type: 'string' } }, required: ['n', 'score', 'rank', 'reason'] } } }, required: ['ratings'] };

/** @param {string} name @returns {Promise<any>} */
const readJson = async name => JSON.parse(await readFile(new URL(name, folder), 'utf8'));
/** @param {string} name @param {unknown} data */
const writeJson = (name, data) => writeFile(new URL(name, folder), JSON.stringify(data, null, 2));
/** One line of the ledger. @param {string} stage @param {object} data */
const record = (stage, data) => appendFile(new URL('ledger.jsonl', out), JSON.stringify({ at: new Date().toISOString(), run, stage, judge: model, ...data }) + '\n');
/** @returns {Promise<any[]>} */
const ledger = async () => existsSync(new URL('ledger.jsonl', out))
  ? (await readFile(new URL('ledger.jsonl', out), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];

/**
 * Asks a judge once and returns its structured answer. Tries twice.
 * @param {string} prompt @param {object} schema @param {string} cwd
 * @returns {Promise<any>}
 */
async function ask(prompt, schema, cwd) {
  const once = () => new Promise((resolve, reject) => {
    const child = spawn('claude', ['-p', '--model', model, '--setting-sources', '', '--strict-mcp-config', '--tools', 'Read',
      '--no-session-persistence', '--output-format', 'json', '--json-schema', JSON.stringify(schema)], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill(), 8 * 60_000);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const answer = JSON.parse(stdout).structured_output;
        if (!answer) throw new Error('no structured answer');
        resolve(answer);
      } catch (error) {
        reject(new Error(`the judge did not answer (${/** @type {Error} */ (error).message}): ${(stderr || stdout).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
  try { return await once(); } catch { return once(); }
}

const emptyFolder = () => mkdtemp(join(tmpdir(), 'viz-explore-'));
/** What the site has and what earlier runs chose, so a judge can spot a repeat. */
async function taken() {
  const graph = await callTool('catalog', { kind: 'vizzes' }, context());
  const titles = /** @type {any} */ (graph.content[0]).text.split('\n').map((/** @type {string} */ line) => line.split(' | ')[1]).filter(Boolean);
  const briefs = (await ledger()).filter(line => line.stage === 'brief' && line.run !== run).map(line => line.title);
  return [...titles, ...briefs];
}

/** @type {ReturnType<typeof createChecker> | undefined} */
let checker;
const context = () => ({ checker: checker ??= createChecker(), client: 'explore', frameUrl: (/** @type {string} */ path) => path });
/** The text and the pictures of a tool's result. @param {string} name @param {object} args */
async function tool(name, args) {
  const result = await callTool(name, args, context());
  const text = result.content.filter(part => part.type === 'text').map(part => /** @type {any} */ (part).text).join('\n');
  if (result.isError) throw new Error(text);
  return { text, pictures: result.content.filter(part => part.type === 'image').map(part => Buffer.from(/** @type {any} */ (part).data, 'base64')) };
}

async function topics() {
  /** @type {{ title: string, about: string }[]} */
  const candidates = await readJson('topics.json');
  const answer = await ask(`You judge candidate topics for ${site}

Rate each topic below, before anyone has decided what exactly to show about it. A good topic is one where seeing something move or change makes it click, which a curious person would want to understand, and which a small picture with a few controls can carry. A poor one is not visual, is too broad or too narrow to matter, is common textbook fare with a hundred visualizations already, or repeats something already there.

${scale}
${ranked}

Already on the site or in the making (a repeat of one of these rates 1):
${(await taken()).map(title => `- ${title}`).join('\n')}

Candidates:
${candidates.map((topic, n) => `${n + 1}. ${topic.title}: ${topic.about}`).join('\n')}`, rated, await emptyFolder());
  const ratings = candidates.map((topic, n) => ({ ...topic, ...answer.ratings.find((/** @type {any} */ r) => r.n === n + 1), n: undefined }));
  await writeJson('topics.rated.json', ratings);
  await record('topics', { ratings });
  console.log(JSON.stringify(ratings, null, 1));
}

async function insights() {
  /** @type {{ title: string, about: string, candidates: { insight: string }[] }} */
  const { title, about, candidates } = await readJson('insights.json');
  const answer = await ask(`You judge candidate insights for ${site}

The topic is settled: "${title}" (${about}). Each candidate below is the one sentence a visualization of it would show. Rate each sentence, before anyone has designed the picture. A good insight is true, specific, says why or how and not only that, is not obvious to a curious adult, and is something a picture that the viewer changes can show. A poor one is vague, a definition, a mere fact or number, trivial, wrong, two insights in one, or needs words rather than a picture.

${scale}
${ranked}

Candidates:
${candidates.map((candidate, n) => `${n + 1}. ${candidate.insight}`).join('\n')}`, rated, await emptyFolder());
  const ratings = candidates.map((candidate, n) => ({ insight: candidate.insight, ...answer.ratings.find((/** @type {any} */ r) => r.n === n + 1), n: undefined }));
  await writeJson('insights.rated.json', ratings);
  await record('insights', { title, ratings });
  console.log(JSON.stringify(ratings, null, 1));
}

async function start() {
  const brief = await readJson('brief.json');
  const { text } = await tool('new_draft', { title: brief.title, insight: brief.insight, notes: brief.notes, id: brief.id, model: brief.model ?? 'opus' });
  const key = /^Draft key: (\S+)/.exec(text)?.[1];
  await writeJson('draft.json', { key });
  await mkdir(new URL('work/', folder), { recursive: true });
  await record('brief', { key, title: brief.title, insight: brief.insight, why: brief.why, sources: brief.sources });
  console.log(text);
  console.log(`\nWrite the files into ${new URL('work/', folder).pathname} and check them with: node scripts/explore.mjs write ${run}`);
}

/** A hash of the files in work/, so a judgement stays with the files it judged. */
async function workHash() {
  const hash = createHash('sha256');
  for (const name of vizFiles) {
    const file = new URL(`work/${name}`, folder);
    if (existsSync(file)) hash.update(name).update(await readFile(file));
  }
  return hash.digest('hex').slice(0, 12);
}

async function write() {
  const { key } = await readJson('draft.json');
  /** @type {Record<string, string>} */
  const changed = {};
  for (const name of vizFiles) {
    const file = new URL(`work/${name}`, folder);
    if (existsSync(file)) changed[name] = await readFile(file, 'utf8');
  }
  const { text, pictures } = await tool('write_draft', { draft: key, files: changed });
  if (pictures[0]) await writeFile(new URL('work/picture.png', folder), pictures[0]);
  const result = JSON.parse(text);
  await record('attempt', { key, attempt: result.attempt, tier: result.tier, files: await workHash(), problems: result.problems.length + result.typeErrors.length });
  console.log(text);
  if (pictures[0]) console.log(`Picture at the defaults: ${new URL('work/picture.png', folder).pathname}`);
}

/** Pictures of the draft's latest attempt at its defaults and presets, about a laptop screen each. */
/** @param {string} [ref] a draft key or a viz id; this run's draft by default @param {URL} [dir] where the pictures go */
async function shots(ref, dir) {
  const key = ref ?? (await readJson('draft.json')).key;
  const about = JSON.parse((await tool('get_viz', { vizzes: [{ viz: key }], source: false })).text);
  /** @type {{ label: string, values: object }[]} */
  const views = [{ label: 'Default values', values: {} }, ...about.presets].slice(0, 6);
  const into = dir ?? new URL(`shots/${about.attempt}/`, folder);
  await mkdir(into, { recursive: true });
  const { pictures } = await tool('preview', { vizzes: views.map(view => ({ viz: key, values: view.values })), size: 'large' });
  const taken = [];
  for (const [n, view] of views.entries()) {
    await writeFile(new URL(`${n}.png`, into), pictures[n]);
    taken.push({ label: view.label, file: new URL(`${n}.png`, into).pathname });
  }
  return { key, about, taken };
}

/**
 * A blind viewer and two judges on the pictures of a draft or a viz.
 * @param {string} [ref] @param {URL} [dir]
 */
async function verdictOf(ref, dir) {
  const { key, about, taken } = await shots(ref, dir);
  const cwd = await emptyFolder();
  const list = [];
  for (const [n, shot] of taken.entries()) {
    await writeFile(join(cwd, `${n}.png`), await readFile(shot.file));
    list.push(`- ${join(cwd, `${n}.png`)}: ${shot.label}`);
  }
  const controls = Object.values(about.params).map((/** @type {any} */ param) => param.label).join(', ') || 'none';
  const pictures = `Controls the viewer can change: ${controls}\n\nRead these pictures of it, taken at different settings:\n${list.join('\n')}`;

  // A viewer who has not been told the insight says what they see.
  const guess = await ask(`You look at a small interactive visualization on ${site}

${pictures}

Nobody tells you its title or what it is meant to show. Look as a curious adult who does not know the subject would: go only by what the pictures show and how they differ, not by what you know about the subject you recognise. Say in one sentence the insight such a viewer would take away. Then say what, if anything, is unclear or hard to read.`,
  { type: 'object', properties: { insight: { type: 'string' }, unclear: { type: 'string' } }, required: ['insight', 'unclear'] }, cwd);

  const verdict = () => ask(`You judge a visualization for ${site}

Title: ${about.title}
${pictures}

Insight it is meant to show: ${about.insight}
A viewer who was not told this took away: "${guess.insight}" They found unclear: "${guess.unclear}"

Rate the visualization, not the topic or the sentence: would a viewer who plays with it see the intended insight for themselves? A good one makes the insight visible in the picture and in how it changes between settings, and the untold viewer came close to it. A poor one is cluttered or bare, shows something else, needs its text to be understood, is only a labelled diagram or a plain chart, or has overlapping or unreadable parts.

${scale}
A 3 means a curious adult who does not know the subject would get the insight from the picture alone, and that you find no fault a viewer would stumble over. A clever picture that only someone who knows the subject can read is a 2, and so is one with a fault that matters. An elaborate picture is not a better one.
Then list the faults that most hold it back, most important first, each one concrete enough to act on (at most 4; none if there are none).`,
  { type: 'object', properties: { score: { type: 'integer', minimum: 1, maximum: 3 }, reason: { type: 'string' }, faults: { type: 'array', items: { type: 'string' } } }, required: ['score', 'reason', 'faults'] }, cwd);

  // Two judges who do not see each other; the lower score counts.
  const verdicts = (await Promise.all([verdict(), verdict()])).sort((a, b) => a.score - b.score);
  const [low, other] = verdicts;
  return { key, about, taken, guess, low, other, scores: verdicts.map(v => v.score) };
}

async function judge() {
  const { key, about, taken, guess, low, other, scores } = await verdictOf();
  const result = { key, attempt: about.attempt, files: await workHash(), tier: about.tier, title: about.title, insight: about.insight, guess, ...low, scores, second: other, shot: taken[0].file };
  await record('viz', result);
  console.log(JSON.stringify({ attempt: about.attempt, tier: about.tier, blindViewer: guess, score: low.score, scores: result.scores, reason: low.reason, faults: [...low.faults, ...other.faults], pictures: taken }, null, 1));
}

/**
 * The site's own vizzes through the same viewer and judges, for the page of `npm run judge`:
 * judge/ratings/<model>-strict.json. Skips those already judged. `site mse bezier` judges only those.
 */
async function siteVizzes() {
  const ids = process.argv.slice(3);
  const catalog = /** @type {any} */ ((await callTool('catalog', { kind: 'vizzes' }, context())).content[0]).text;
  const all = catalog.split('\n').map((/** @type {string} */ line) => line.split(' | ')[0].replace(/^viz /, '').trim()).filter((/** @type {string} */ id) => /^[a-z0-9-]+$/.test(id));
  const file = new URL(`judge/ratings/${model}-strict.json`, root);
  await mkdir(new URL('judge/ratings/', root), { recursive: true });
  /** @type {Record<string, any>} */
  const ratings = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : {};
  const queue = (ids.length ? ids : all).filter((/** @type {string} */ id) => ids.length || !ratings[id]?.viz);
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        const { guess, low, scores } = await verdictOf(id, new URL(`site-shots/${id}/`, out));
        ratings[id] = { viz: { score: low.score, reason: `${low.reason} Judges: ${scores.join(', ')}. Blind viewer: “${guess.insight}”` } };
        await writeFile(file, JSON.stringify(ratings, null, 2));
        console.log(`${id}: ${scores.join(', ')}`);
      } catch (error) {
        console.error(`✗ ${id}: ${/** @type {Error} */ (error).message}`);
      }
    }
  }));
}

async function page() {
  const lines = await ledger();
  const runs = existsSync(new URL('runs/', out)) ? (await readdir(new URL('runs/', out))).sort() : [];
  const data = runs.map(name => {
    const of = (/** @type {string} */ stage) => lines.filter(line => line.run === name && line.stage === stage);
    const vizzes = of('viz');
    // The verdict that counts is the latest on the files of the last attempt: a builder may go back to a better attempt.
    const kept = of('attempt').at(-1)?.files;
    const final = vizzes.findLast(viz => kept && viz.files === kept) ?? vizzes.at(-1);
    return {
      run: name, brief: of('brief').at(-1), topics: of('topics').map(line => line.ratings), insights: of('insights').map(line => line.ratings),
      attempts: of('attempt').length, viz: vizzes.map(({ attempt, tier, score, scores, reason, faults, guess }) => ({ attempt, tier, score, scores, reason, faults, guess })),
      final: final && { attempt: final.attempt, score: final.score, scores: final.scores, reason: final.reason, faults: final.faults, guess: final.guess },
      shot: final?.shot.replace(out.pathname, ''),
    };
  });
  const template = await readFile(new URL('scripts/explore.html', root), 'utf8');
  await writeFile(new URL('index.html', out), template.replace('/*DATA*/null', JSON.stringify(data).replaceAll('<', '\\u003c')));
  console.log(`Page: ${new URL('index.html', out).pathname}`);
}

const commands = { topics, insights, new: start, write, shots: async () => console.log(JSON.stringify((await shots()).taken, null, 1)), judge, page, site: siteVizzes };
if (!(command in commands) || (!['page', 'site'].includes(command) && !run)) {
  console.error('Usage: node scripts/explore.mjs topics|insights|new|write|shots|judge <run>, or page');
  process.exit(1);
}
await mkdir(['page', 'site'].includes(command) ? out : folder, { recursive: true });
try {
  await commands[/** @type {keyof typeof commands} */ (command)]();
} catch (error) {
  console.error(/** @type {Error} */ (error).message);
  process.exitCode = 1;
}
process.exit();
