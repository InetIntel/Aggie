#!/usr/bin/env node
'use strict';

/**
 * Fills in the hourly series and the alerts of a RIPE Atlas feed's anchor rows from history.
 *
 * Fetches each anchor row a day at a time, saves the hourly roll-ups, replays the alert
 * rules (backend/fetching/atlasReplay.js) and creates a report per alert found. A gap in
 * the data counts as a disconnect, since there's no probe status for the past.
 *
 * Safe to rerun, even next to the live feed: hours are upserted and alerts use the same
 * guids as the channel. Measurements with no history for the probe are skipped.
 *
 * Usage: node backend/scripts/backfill-atlas-anchor.js --source <sourceId> --from YYYY-MM-DD --to YYYY-MM-DD [--dry-run]
 */

require('dotenv').config();

const database = require('../database'); // connects on require
const Source = require('../models/source');
const Report = require('../models/report');
const AtlasSeries = require('../models/atlasSeries');
const atlasApi = require('../fetching/atlasApi');
const AtlasChannel = require('../fetching/channels/atlas');
const { parseResults } = require('../fetching/atlasParse');
const { foldHourly, buildChart, HOUR_MS, DAY_MS } = require('../fetching/atlasSeries');
const { replayAnchor } = require('../fetching/atlasReplay');
const { ensureAtlasTags } = require('../fetching/hooks/postToReport');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const DRY_RUN = args.includes('--dry-run');

async function fetchHistory({ measurementId, probeId, fromMs, toMs }) {
  const hours = new Map();
  for (let day = fromMs; day < toMs; day += DAY_MS) {
    const rows = await atlasApi.fetchResults(measurementId, {
      start: day / 1000,
      stop: Math.min(day + DAY_MS, toMs) / 1000,
      probeIds: [probeId],
    });
    foldHourly(parseResults('ping', rows)).forEach((h) => hours.set(h.hour.getTime(), h));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return [...hours.values()].sort((a, b) => a.hour - b.hour);
}

async function main() {
  const sourceId = flag('source');
  const from = flag('from');
  const to = flag('to');
  if (!sourceId || !from || !to) {
    console.error('Usage: backfill-atlas-anchor.js --source <id> --from YYYY-MM-DD --to YYYY-MM-DD [--dry-run]');
    process.exit(1);
  }
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Math.min(Date.parse(`${to}T00:00:00Z`), Date.now());

  const source = await Source.findById(sourceId);
  if (!source || source.media !== 'atlas') throw new Error('That is not a RIPE Atlas feed.');

  const channel = new AtlasChannel({
    sourceId: source._id,
    measurements: source.atlasMeasurements,
    thresholds: source.atlasThresholds,
    probeCC: source.keywords,
    asns: source.asns,
  });
  const anchorRows = channel.rows.filter((row) => row.probeIds.length > 0);
  const probeIds = [...new Set(anchorRows.flatMap((row) => row.probeIds))];
  if (!probeIds.length) throw new Error('This feed has no anchor rows (rows with probe IDs).');

  const warmup = 8 * DAY_MS; // baselines need history before the first hour judged
  let created = 0;

  for (const probeId of probeIds) {
    const probe = await atlasApi.fetchProbe(probeId);
    const rows = anchorRows.filter((row) => row.probeIds.includes(probeId));
    const series = [];

    for (const row of rows) {
      const hours = await fetchHistory({ measurementId: row.measurementId, probeId, fromMs: fromMs - warmup, toMs });
      if (!hours.length) {
        console.log(`m${row.measurementId} (${row.label}): no history for probe ${probeId}, skipped`);
        continue;
      }
      console.log(`m${row.measurementId} (${row.label}): ${hours.length} hourly buckets, first ${hours[0].hour.toISOString()}`);
      if (!DRY_RUN) await AtlasSeries.saveHours(source._id, `m${row.measurementId}`, probeId, probe.asn, hours);
      series.push({ key: `m${row.measurementId}`, label: row.label, row, hours });
    }
    if (!series.length || !probe.asn) continue;

    const episodes = replayAnchor({ series, fromMs, toMs, thresholds: source.atlasThresholds });
    const base = `atlas:${source._id}:anchor:as${probe.asn}`;
    console.log(`probe ${probeId} (AS${probe.asn}): ${episodes.length} alert(s) in range`);

    for (const episode of episodes) {
      const nowHour = episode.lastFiringMs;
      // Built as first raised so the guid matches the live channel; the final kind is applied below.
      const evaluation = { ...episode.firstEvaluation, startMs: episode.startMs };
      const chart = buildChart({
        series,
        anchorMs: nowHour,
        affectedKeys: episode.affected.map((a) => a.key),
        alertStartMs: episode.startMs,
        disconnectedFromMs: episode.kind === 'disconnect' ? episode.startMs : null,
      });
      const post = await channel.anchorAlertPost({
        probeId, probe, base, scope: `as${probe.asn}`, evaluation, series, chart, nowHour,
      });
      // The text follows the final kind, so a spike that became a disconnect reads as one.
      const finalText = AtlasChannel.describeAnchorAlert({ asn: probe.asn, evaluation: { ...episode.evaluation, kind: episode.kind } });
      const ended = episode.endMs !== null ? episode.endMs : (toMs >= Date.now() - HOUR_MS ? null : toMs);
      console.log(`  ${new Date(episode.startMs).toISOString()} ${episode.kind}${ended ? '' : ' (ongoing)'} ${finalText}`);

      if (DRY_RUN) continue;
      if (await Report.exists({ guid: post.platformID })) continue;

      const tags = await ensureAtlasTags(post.raw.tagNames);
      await Report.create({
        authoredAt: post.authoredAt,
        fetchedAt: new Date(),
        content: finalText,
        author: post.author,
        url: post.url,
        guid: post.platformID,
        isOutageEvent: true,
        isAsnScoped: true,
        asn: post.asn,
        countryCode: post.countryCode,
        geoScope: post.geoScope,
        eventAggKeyBase: post.eventAggKeyBase,
        outageStartedAt: new Date(episode.startMs),
        outageEndedAt: ended ? new Date(ended) : null,
        isOutageOngoing: !ended,
        smtcTags: tags,
        metadata: { rawAPIResponse: { ...post.raw, kind: episode.kind } },
        _sources: [String(source._id)],
        _media: ['atlas'],
        _sourceNicknames: [source.nickname],
      });
      created += 1;
    }
  }

  console.log(DRY_RUN ? 'Dry run: nothing was written.' : `Done. ${created} alert report(s) created.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(), 500));
