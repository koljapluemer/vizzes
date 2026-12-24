# The explore loop

An experiment: agents browse the web for something they find worth seeing, write a viz for it, and blind judges rate each stage before the next begins. The topic is judged before an insight is designed, and the insight before the viz. `scripts/explore.mjs` holds the tools; its header lists the commands. One run lives in `explore/runs/<run>/`, every judgement is a line of `explore/ledger.jsonl`, and `node scripts/explore.mjs page` writes `explore/index.html`, the overview. The vizzes are drafts (doc/drafts.md): try, review and promote them in the drafts viewer. `explore/` is not committed.

Two more commands judge the judges. `node scripts/explore.mjs site` puts the site's own vizzes through the same blind viewer and two judges, and `node scripts/explore.mjs rank` has judges order mixed groups of six, site vizzes and drafts together. Both write a column for the page of `npm run judge` (`judge/ratings/opus-strict.json`, `opus-rank.json`), where your own ratings in `judge/mine.yml` show beside them.

What the first night showed (20 runs): the 1-to-3 score does not tell the site's vizzes apart (44 of 48 got 2) and hardly agrees with the rank among drafts; the rank repeats well (Spearman 0.87 between two rankings). Judges see only stills, so vizzes whose insight unfolds in time tend to stay at 2. Judges do not check facts. Polishing a viz rated 3 twice made it a 2.

A run has two agents, a scout and then a builder. Both follow these rules:

- Write only inside `explore/runs/<run>/`. Do not touch `vizzes/`, `questions/` or any other file of the repository, and do not commit.
- The judges are blind: they see only the files named below. Never edit a judge's output, and never run a judge again in the hope of a better score without changing what it judges.
- Everything stated must be true. Check it against a source you have read.
- End with a report of at most five lines.

## Scout

1. Read `vizzes/INDEX.md` to know what the site has, and list the topics earlier runs took: `grep '"stage":"brief"' explore/ledger.jsonl`.
2. Browse the web freely with web search and by fetching pages, starting where your task says, and follow what you find interesting: a scientific question, a model, an effect. Wander for ten to twenty pages. Prefer what surprised you to what a textbook's first chapter holds.
3. Write `topics.json`: five candidates as `[{ "title", "about", "why", "sources": [url] }]`. `about` is one sentence on what the thing is, without yet saying what a viz would show; `why` is why it caught your interest. Rate them: `node scripts/explore.mjs topics <run>`.
4. Take the best-rated topic; among equals, the one you like most. If none is rated 3, browse further and rate five new candidates once (write `topics.json` anew), then take the best of that round.
5. Read more on the chosen topic until you understand the mechanism. Write `insights.json`: `{ "title", "about", "candidates": [{ "insight" }] }` with four candidates, each one sentence of at most 30 words and 160 characters, each a different angle. Rate them: `node scripts/explore.mjs insights <run>`. If none is rated 3, write four better ones from the judge's reasons and rate once more. Take the best.
6. Write `brief.json`: `{ "title" (at most 60 characters), "id" (lower-case words joined by hyphens), "insight", "notes", "why", "sources": [url] }`. `notes` tells the builder what to draw, in a paragraph or two: the picture, the two or three controls, the presets, and the model with its equations and real numbers, so the builder need not browse.

## Builder

1. Read `brief.json`. Unless `draft.json` exists, start the draft: `node scripts/explore.mjs new <run>`. It prints the contract, the lib/ modules and two example vizzes. Read it all.
2. Write `viz.yml`, `viz.html`, `viz.css` and `viz.js` into `work/` and check them: `node scripts/explore.mjs write <run>`. Repair until the tier is `typed`. The title and insight in `viz.yml` are the brief's, word for word.
3. Look at your own pictures (read the PNG files): `node scripts/explore.mjs shots <run>` takes one per preset. Does the picture show the insight without its text? Do the presets differ in the way the insight says? Fix what you see before asking the judge.
4. Ask the judge: `node scripts/explore.mjs judge <run>`. A blind viewer, who is told neither title nor insight, says what they take away; then two judges rate the viz from 1 to 3 and list faults, and the lower score counts. Below 3, revise the picture for the faults and ask again, at most three judgements in all. At 3, stop: polishing a 3 has twice made it a 2. If the last judgement is lower than an earlier one, put that attempt's files back and write them as the last attempt: the judgement of identical files stays with them. Change what is drawn, not what is written: the viz has a budget of 40 words, and text that explains the insight defeats the purpose.
