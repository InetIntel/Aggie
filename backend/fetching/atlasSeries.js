'use strict';

// Hourly roll-ups of a probe's pings, and the chart saved on an alert.

const { median } = require('./atlasSummary');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CHART_DAYS = 14;
const CHART_MAX_SERIES = 6;

function hourStart(tsSeconds) {
  return Math.floor((tsSeconds * 1000) / HOUR_MS) * HOUR_MS;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

// Failed pings count in `failed` and never in the RTT numbers.
function foldHourly(observations) {
  const buckets = new Map();
  observations.forEach((obs) => {
    const hour = hourStart(obs.ts);
    const bucket = buckets.get(hour) || { hour, n: 0, ok: 0, failed: 0, rtts: [] };
    bucket.n += 1;
    if (obs.ok) {
      bucket.ok += 1;
      if (typeof obs.rtt === 'number') bucket.rtts.push(obs.rtt);
    } else {
      bucket.failed += 1;
    }
    buckets.set(hour, bucket);
  });

  return [...buckets.values()]
    .sort((a, b) => a.hour - b.hour)
    .map(({ hour, n, ok, failed, rtts }) => {
      const sorted = [...rtts].sort((a, b) => a - b);
      return {
        hour: new Date(hour),
        n,
        ok,
        failed,
        rttMedian: median(sorted),
        rttP95: percentile(sorted, 0.95),
        rttMax: sorted.length ? sorted[sorted.length - 1] : null,
        rttMin: sorted.length ? sorted[0] : null,
      };
    });
}

// Saved on the alert so opening it never calls Atlas. Affected series go first and the
// total is capped at CHART_MAX_SERIES to keep the report small.
function buildChart({ series, anchorMs, affectedKeys = [], alertStartMs, alertEndMs, disconnectedFromMs }) {
  const toMs = (value) => (value instanceof Date ? value.getTime() : Number(value));
  const from = anchorMs - CHART_DAYS * DAY_MS;
  const ordered = [
    ...series.filter((s) => affectedKeys.includes(s.key)),
    ...series.filter((s) => !affectedKeys.includes(s.key)),
  ].slice(0, CHART_MAX_SERIES);

  return {
    fromMs: from,
    toMs: anchorMs,
    alertStartMs: alertStartMs || null,
    alertEndMs: alertEndMs || null,
    disconnectedFromMs: disconnectedFromMs || null,
    series: ordered.map((s) => ({
      key: s.key,
      label: s.label,
      // [hourMs, medianRttMs | null, failedPercent]
      points: s.hours
        .filter((h) => toMs(h.hour) >= from && toMs(h.hour) <= anchorMs)
        .map((h) => [
          toMs(h.hour),
          h.rttMedian === null || h.rttMedian === undefined ? null : Math.round(h.rttMedian * 10) / 10,
          h.n ? Math.round((h.failed / h.n) * 100) : 0,
        ]),
    })),
  };
}

module.exports = { HOUR_MS, DAY_MS, CHART_DAYS, hourStart, foldHourly, buildChart };
