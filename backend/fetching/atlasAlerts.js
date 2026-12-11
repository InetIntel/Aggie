'use strict';

// Alert rules for RIPE Atlas. Nothing in here touches the database or the network, so
// the channel, the backfill and the backtest all run the same rules.
// The numbers are starting values the team hasn't confirmed. A feed can override them
// through atlasThresholds on the Source.

const { median } = require('./atlasSummary');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const DEFAULT_THRESHOLDS = {
  // all-probe measurements
  minProbes: 5,            // below this many reporting probes a failure rate isn't trusted
  failureRate: 0.5,        // share of probes (or samples) that must fail
  minAsnProbes: 3,         // probes an AS needs before it gets its own alert
  participationRatio: 0.5, // alert when fewer than this share of the usual probes report
  baselineRuns: 12,        // earlier runs that define the usual probe count and RTT

  // RTT (anchor series and ping runs)
  rttFactor: 3,            // RTT must be above baseline times this...
  rttFloorMs: 100,         // ...and above baseline plus this many ms
  minSamples: 5,           // samples an hour needs to count
  spikeWindow: 3,          // look at the last N hours
  spikeHours: 2,           // and need this many of them abnormal
  baselineDays: 7,         // history behind the baseline
  minBaselineHours: 48,    // hours of history needed before RTT can alert

  // anchor series only
  gapHours: 2,             // no samples this long and the probe is down: disconnect
  silentHours: 3,          // no samples this long but the probe is Connected: no results
  recoveryHours: 2,        // quiet hours before an anchor alert closes
  recoveryRuns: 2,         // normal runs before an all-probe alert closes
};

const LIMITS = {
  minProbes: [1, 1000],
  failureRate: [0.05, 1],
  minAsnProbes: [1, 1000],
  participationRatio: [0.05, 1],
  baselineRuns: [3, 100],
  rttFactor: [1.1, 100],
  rttFloorMs: [0, 10000],
  minSamples: [1, 1000],
  spikeWindow: [1, 24],
  spikeHours: [1, 24],
  baselineDays: [1, 60],
  minBaselineHours: [1, 24 * 60],
  gapHours: [1, 72],
  silentHours: [1, 72],
  recoveryHours: [1, 72],
  recoveryRuns: [1, 24],
};

// Defaults plus any override that is a number inside its limits.
function resolveThresholds(overrides = {}) {
  const resolved = { ...DEFAULT_THRESHOLDS };
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const raw = overrides && overrides[key];
    if (raw === undefined || raw === null || raw === '') continue;
    const value = Number(raw);
    if (value >= min && value <= max) resolved[key] = value;
  }
  if (resolved.spikeHours > resolved.spikeWindow) resolved.spikeHours = resolved.spikeWindow;
  return resolved;
}

// Checks overrides coming from the API. Returns an error message, or null when fine.
function validateThresholds(overrides) {
  if (overrides === undefined || overrides === null) return null;
  if (typeof overrides !== 'object' || Array.isArray(overrides)) return 'atlasThresholds must be an object.';
  for (const key of Object.keys(overrides)) {
    if (!LIMITS[key]) return `Unknown alert setting: ${key}.`;
    const value = Number(overrides[key]);
    const [min, max] = LIMITS[key];
    if (!Number.isFinite(value) || value < min || value > max) {
      return `Alert setting ${key} must be between ${min} and ${max}.`;
    }
  }
  const windowHours = Number(overrides.spikeWindow ?? DEFAULT_THRESHOLDS.spikeWindow);
  const abnormalHours = Number(overrides.spikeHours ?? DEFAULT_THRESHOLDS.spikeHours);
  if (abnormalHours > windowHours) return 'spikeHours cannot be more than spikeWindow.';
  return null;
}

const toMs = (value) => (value instanceof Date ? value.getTime() : Number(value));

// The usual probe count or RTT. Zeros are skipped so a shutdown doesn't pull the
// baseline down to nothing while it's happening.
function baselineFrom(values) {
  const positive = values.filter((v) => typeof v === 'number' && v > 0);
  return positive.length ? median(positive) : null;
}

function inRanges(ms, ranges) {
  return ranges.some((range) => ms >= range.start && ms < range.end);
}

// Median of the hourly medians over the baselineDays before the hours being judged.
// Hours inside an earlier alert are skipped so a long spike doesn't become the norm.
function seriesBaseline({ hours, nowHour, th, excludeRanges = [] }) {
  const windowStart = nowHour - (th.spikeWindow - 1) * HOUR_MS; // first hour being judged
  const from = windowStart - th.baselineDays * DAY_MS;
  const usable = hours.filter((h) => {
    const ms = toMs(h.hour);
    return ms >= from && ms < windowStart && h.n >= th.minSamples
      && typeof h.rttMedian === 'number' && !inRanges(ms, excludeRanges);
  });
  if (usable.length < th.minBaselineHours) return null;
  return median(usable.map((h) => h.rttMedian));
}

// nowHour: start of the last full hour, in ms.
function evaluateSeries({ hours, nowHour, th, excludeRanges = [] }) {
  const baseline = seriesBaseline({ hours, nowHour, th, excludeRanges });
  const windowStart = nowHour - (th.spikeWindow - 1) * HOUR_MS;
  const recent = hours.filter((h) => toMs(h.hour) >= windowStart && toMs(h.hour) <= nowHour);

  let spike = null;
  if (baseline !== null) {
    const bad = recent.filter((h) => h.n >= th.minSamples && typeof h.rttMedian === 'number'
      && h.rttMedian > baseline * th.rttFactor && h.rttMedian > baseline + th.rttFloorMs);
    if (bad.length >= th.spikeHours) {
      const peak = Math.max(...bad.map((h) => h.rttMedian));
      spike = {
        baseline,
        peak,
        factor: peak / baseline,
        startMs: Math.min(...bad.map((h) => toMs(h.hour))),
      };
    }
  }

  const failing = recent.filter((h) => h.n >= th.minSamples && h.failed / h.n >= th.failureRate);
  let failure = null;
  if (failing.length >= th.spikeHours) {
    const worst = Math.max(...failing.map((h) => h.failed / h.n));
    failure = {
      failedShare: worst,
      startMs: Math.min(...failing.map((h) => toMs(h.hour))),
    };
  }
  return { baseline, spike, failure };
}

// Judges all series of one probe together. probe is null when its status is unknown (backfill).
function evaluateAnchor({ series, nowHour, probe = null, th, excludeRanges = [] }) {
  const lastSample = series.reduce((latest, s) => {
    const sampled = s.hours.filter((h) => h.n > 0).map((h) => toMs(h.hour));
    return sampled.length ? Math.max(latest, ...sampled) : latest;
  }, 0);
  const gapHours = lastSample ? Math.round((nowHour - lastSample) / HOUR_MS) : null;
  const status = probe ? probe.status : null;
  const connected = status === 'Connected';

  if (gapHours !== null && gapHours >= th.gapHours && !connected) {
    return {
      firing: true,
      kind: 'disconnect',
      reasons: [{ kind: 'disconnect', lastSampleMs: lastSample, probeStatus: status }],
      affected: [],
      startMs: lastSample + HOUR_MS,
    };
  }
  if (gapHours !== null && gapHours >= th.silentHours && connected) {
    return {
      firing: true,
      kind: 'no_results',
      reasons: [{ kind: 'no_results', lastSampleMs: lastSample, probeStatus: status }],
      affected: [],
      startMs: lastSample + HOUR_MS,
    };
  }

  const affected = [];
  series.forEach((s) => {
    const result = evaluateSeries({ hours: s.hours, nowHour, th, excludeRanges });
    if (result.spike || result.failure) affected.push({ key: s.key, label: s.label, ...result });
  });
  if (affected.length === 0) return { firing: false, kind: null, reasons: [], affected: [], startMs: null };

  const anySpike = affected.some((a) => a.spike);
  const kind = anySpike ? 'rtt_spike' : 'high_failure';
  const reasons = [];
  if (anySpike) reasons.push({ kind: 'rtt_spike' });
  if (affected.some((a) => a.failure)) reasons.push({ kind: 'high_failure' });
  const starts = affected.flatMap((a) => [a.spike && a.spike.startMs, a.failure && a.failure.startMs].filter(Boolean));
  return { firing: true, kind, reasons, affected, startMs: Math.min(...starts) };
}

// Returns one { level: 'country' | 'asn', asn, kind, reasons } per alert for this run.
// baseline is { probes, rtt } from earlier runs. A stopped measurement never alerts.
function evaluateRun({ summary, baseline = {}, measurementOngoing = true, th }) {
  if (!measurementOngoing) return [];

  if (summary.probesReported === 0) {
    return [{ level: 'country', asn: null, kind: 'no_results', reasons: [{ kind: 'no_results', expected: baseline.probes || null }] }];
  }

  const alerts = [];
  const reasons = [];

  if (baseline.probes && summary.probesReported < baseline.probes * th.participationRatio) {
    reasons.push({ kind: 'low_participation', reported: summary.probesReported, expected: baseline.probes });
  }
  if (summary.probesReported >= th.minProbes && summary.failCount / summary.probesReported >= th.failureRate) {
    reasons.push({ kind: 'high_failure', failed: summary.failCount, reported: summary.probesReported });
  }
  const certReason = invalidCertificates(summary.invalidCount, summary.okCount, th.minProbes, th);
  if (certReason) reasons.push(certReason);
  if (summary.type === 'ping' && baseline.rtt && typeof summary.medianRtt === 'number'
    && summary.medianRtt > baseline.rtt * th.rttFactor && summary.medianRtt > baseline.rtt + th.rttFloorMs) {
    reasons.push({ kind: 'rtt_spike', rtt: summary.medianRtt, baseline: baseline.rtt });
  }
  if (reasons.length) alerts.push({ level: 'country', asn: null, kind: reasons[0].kind, reasons });

  summary.asns.forEach((row) => {
    if (!row.asn || row.reported < th.minAsnProbes) return;
    const asnReasons = [];
    const failed = row.reported - row.ok;
    if (failed / row.reported >= th.failureRate) {
      asnReasons.push({ kind: 'high_failure', failed, reported: row.reported });
    }
    const asnCert = invalidCertificates(row.invalid, row.ok, th.minAsnProbes, th);
    if (asnCert) asnReasons.push(asnCert);
    if (asnReasons.length) {
      alerts.push({ level: 'asn', asn: row.asn, kind: asnReasons[0].kind, reasons: asnReasons });
    }
  });
  return alerts;
}

// SSL runs only: too many of the probes that got a certificate got a bad one.
function invalidCertificates(invalid, received, minProbes, th) {
  if (!invalid || received < minProbes || invalid / received < th.failureRate) return null;
  return { kind: 'invalid_cert', invalid, received };
}

// An open alert closes once it hasn't fired for neededMs, counted from the last time it did.
function decideEpisode({ open, firing, lastFiringMs = 0, nowMs, neededMs }) {
  if (firing) return { action: open ? 'update' : 'open' };
  if (!open) return { action: 'none' };
  return nowMs - lastFiringMs >= neededMs ? { action: 'close' } : { action: 'hold' };
}

function scopeKey(level, asn) {
  return level === 'asn' ? `as${asn}` : 'country';
}

module.exports = {
  HOUR_MS,
  DEFAULT_THRESHOLDS,
  resolveThresholds,
  validateThresholds,
  baselineFrom,
  seriesBaseline,
  evaluateSeries,
  evaluateAnchor,
  evaluateRun,
  decideEpisode,
  scopeKey,
};
