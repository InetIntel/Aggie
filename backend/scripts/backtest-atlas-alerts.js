#!/usr/bin/env node
'use strict';

// Replays the anchor alert rules over history and prints each alert, to check thresholds
// against known events. Nothing is written to the database.
//
//   node backend/scripts/backtest-atlas-alerts.js --probe 7648 --from 2025-12-01 --to 2026-02-01
//     [--measurements 1001,1010,2001,2010] [--cache /some/dir] [--rttFactor 3 --rttFloorMs 100 ...]
//
// Results come from the public Atlas API a day at a time. --cache keeps the hourly
// roll-ups on disk so a rerun with other thresholds doesn't fetch again.

const fs = require('fs');
const path = require('path');
const atlasApi = require('../fetching/atlasApi');
const { parseResults } = require('../fetching/atlasParse');
const { foldHourly, HOUR_MS, DAY_MS } = require('../fetching/atlasSeries');
const { replayAnchor } = require('../fetching/atlasReplay');
const { LIMITS_KEYS } = (() => ({ LIMITS_KEYS: Object.keys(require('../fetching/atlasAlerts').DEFAULT_THRESHOLDS) }))();

const DEFAULT_MEASUREMENTS = [1001, 1010, 2001, 2010]; // k-root and b-root, v4 and v6

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

async function loadSeries({ probe, measurementId, fromMs, toMs, cacheDir }) {
  const file = cacheDir ? path.join(cacheDir, `atlas-${probe}-${measurementId}-${fromMs}-${toMs}.json`) : null;
  if (file && fs.existsSync(file)) {
    return JSON.parse(fs.readFileSync(file, 'utf8')).map((h) => ({ ...h, hour: new Date(h.hour) }));
  }
  const hours = new Map();
  for (let day = fromMs; day < toMs; day += DAY_MS) {
    const rows = await atlasApi.fetchResults(measurementId, {
      start: day / 1000,
      stop: Math.min(day + DAY_MS, toMs) / 1000,
      probeIds: [probe],
    });
    foldHourly(parseResults('ping', rows)).forEach((h) => hours.set(h.hour.getTime(), h));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const list = [...hours.values()].sort((a, b) => a.hour - b.hour);
  if (file) {
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(list));
  }
  return list;
}

const iso = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const probe = Number(args.probe);
  if (!probe || !args.from || !args.to) {
    console.error('Usage: backtest-atlas-alerts.js --probe <id> --from YYYY-MM-DD --to YYYY-MM-DD [--measurements 1001,2001]');
    process.exit(1);
  }
  const fromMs = Date.parse(`${args.from}T00:00:00Z`);
  const toMs = Date.parse(`${args.to}T00:00:00Z`);
  const measurements = (args.measurements ? args.measurements.split(',') : DEFAULT_MEASUREMENTS).map(Number);
  const thresholds = {};
  LIMITS_KEYS.forEach((key) => { if (args[key] !== undefined) thresholds[key] = Number(args[key]); });

  // Baselines need history before the first day judged.
  const warmup = 8 * DAY_MS;
  const series = [];
  for (const measurementId of measurements) {
    const meta = await atlasApi.fetchMeasurementMeta(measurementId);
    const hours = await loadSeries({ probe, measurementId, fromMs: fromMs - warmup, toMs, cacheDir: args.cache });
    const label = `${meta.target || measurementId} (v${meta.af || '?'})`;
    console.error(`m${measurementId} ${label}: ${hours.length} hourly buckets`);
    series.push({ key: `m${measurementId}`, label, hours });
  }

  const episodes = replayAnchor({ series, fromMs, toMs, thresholds });
  console.log(`\n${episodes.length} alert(s) for probe ${probe}, ${args.from} to ${args.to}\n`);
  episodes.forEach((episode) => {
    const spikes = episode.affected.filter((a) => a.spike);
    const worst = spikes.sort((a, b) => b.spike.factor - a.spike.factor)[0];
    const detail = worst
      ? `${worst.label} peak ${Math.round(worst.spike.peak)} ms vs usual ${Math.round(worst.spike.baseline)} ms (${worst.spike.factor.toFixed(1)}x)`
      : '';
    console.log(
      `${iso(episode.startMs)} to ${episode.endMs ? iso(episode.endMs) : 'ongoing'}  ${episode.kind}`
      + `${episode.firstKind !== episode.kind ? ` (started as ${episode.firstKind})` : ''}  ${detail}`
    );
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
