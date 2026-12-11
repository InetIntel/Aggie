const test = require('node:test');
const assert = require('node:assert/strict');
const {
  HOUR_MS,
  DEFAULT_THRESHOLDS,
  resolveThresholds,
  validateThresholds,
  baselineFrom,
  evaluateSeries,
  evaluateAnchor,
  evaluateRun,
  decideEpisode,
} = require('./atlasAlerts');

const th = resolveThresholds();
const NOW = Date.UTC(2026, 0, 8, 12); // the last complete hour

// hours going back from NOW: history is `count` hours of `rtt`, then `recent` overrides the last hours
function history({ count = 24 * 8, rtt = 80, recent = [] }) {
  const hours = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    hours.push({ hour: new Date(NOW - i * HOUR_MS), n: 15, ok: 15, failed: 0, rttMedian: rtt });
  }
  recent.forEach((override, idx) => {
    const target = hours[hours.length - recent.length + idx];
    if (override === null) hours.splice(hours.indexOf(target), 1);
    else Object.assign(target, override);
  });
  return hours;
}

test('resolveThresholds merges overrides, ignores unknown keys and bad values', () => {
  const merged = resolveThresholds({ rttFactor: 5, bogus: 1, minAsnProbes: -3, failureRate: 'x' });
  assert.equal(merged.rttFactor, 5);
  assert.equal(merged.minAsnProbes, DEFAULT_THRESHOLDS.minAsnProbes);
  assert.equal(merged.failureRate, DEFAULT_THRESHOLDS.failureRate);
  assert.equal(merged.bogus, undefined);
});

test('validateThresholds rejects unknown keys and out-of-range values', () => {
  assert.equal(validateThresholds({ rttFactor: 3 }), null);
  assert.match(validateThresholds({ nope: 1 }), /Unknown/);
  assert.match(validateThresholds({ failureRate: 5 }), /between/);
  assert.match(validateThresholds([1]), /object/);
  assert.match(validateThresholds({ spikeHours: 5 }), /spikeWindow/);
  assert.equal(validateThresholds({ spikeWindow: 6, spikeHours: 5 }), null);
});

test('baselineFrom ignores empty runs so a shutdown does not drag it down', () => {
  assert.equal(baselineFrom([54, 54, 0, 0, 52]), 54);
  assert.equal(baselineFrom([0, 0]), null);
});

test('a sustained rise (2 of the last 3 hours) is an RTT spike', () => {
  const hours = history({ recent: [{ rttMedian: 400 }, { rttMedian: 450 }, { rttMedian: 500 }] });
  const result = evaluateSeries({ hours, nowHour: NOW, th });
  assert.equal(result.baseline, 80);
  assert.ok(result.spike);
  assert.equal(result.spike.peak, 500);
  assert.equal(result.spike.factor, 500 / 80);
});

test('one anomalous hour alone does not alert', () => {
  const hours = history({ recent: [{}, {}, { rttMedian: 500 }] });
  assert.equal(evaluateSeries({ hours, nowHour: NOW, th }).spike, null);
});

test('a 1 ms path doubling does not alert (the floor)', () => {
  const hours = history({ rtt: 1, recent: [{ rttMedian: 5 }, { rttMedian: 5 }, { rttMedian: 5 }] });
  assert.equal(evaluateSeries({ hours, nowHour: NOW, th }).spike, null);
});

test('hours with too few samples do not count', () => {
  const hours = history({ recent: [{ rttMedian: 500, n: 2 }, { rttMedian: 500, n: 2 }, { rttMedian: 500, n: 2 }] });
  assert.equal(evaluateSeries({ hours, nowHour: NOW, th }).spike, null);
});

test('no baseline (less than 48 hours of history) means no RTT alert', () => {
  const hours = history({ count: 30, recent: [{ rttMedian: 500 }, { rttMedian: 500 }, { rttMedian: 500 }] });
  const result = evaluateSeries({ hours, nowHour: NOW, th });
  assert.equal(result.baseline, null);
  assert.equal(result.spike, null);
});

test('hours inside an open alert are left out of the baseline', () => {
  const hours = history({ rtt: 80 });
  hours.slice(100, 160).forEach((h) => { h.rttMedian = 300; });
  const excludeRanges = [{ start: hours[100].hour.getTime(), end: hours[160].hour.getTime() }];
  const withRange = evaluateSeries({ hours, nowHour: NOW, th, excludeRanges });
  assert.equal(withRange.baseline, 80);
});

test('mostly failed pings are a failure', () => {
  const failing = { failed: 10, ok: 5, rttMedian: 90 };
  const hours = history({ recent: [failing, failing, {}] });
  assert.ok(evaluateSeries({ hours, nowHour: NOW, th }).failure);
});

const anchorSeries = (hours, key = 'm1') => [{ key, label: 'K-root (v4)', hours }];

test('anchor: no samples while the probe is Disconnected is a disconnect that starts after the last sample', () => {
  const hours = history({ recent: [null, null, null, null] }); // last 4 hours missing
  const result = evaluateAnchor({ series: anchorSeries(hours), nowHour: NOW, probe: { status: 'Disconnected' }, th });
  assert.equal(result.kind, 'disconnect');
  assert.equal(result.startMs, hours[hours.length - 1].hour.getTime() + HOUR_MS);
});

test('anchor: no samples but the probe says Connected is no_results, and only after the longer wait', () => {
  const four = history({ recent: [null, null, null, null] });
  assert.equal(evaluateAnchor({ series: anchorSeries(four), nowHour: NOW, probe: { status: 'Connected' }, th }).kind, 'no_results');
  const two = history({ recent: [null, null] });
  assert.equal(evaluateAnchor({ series: anchorSeries(two), nowHour: NOW, probe: { status: 'Connected' }, th }).firing, false);
});

test('anchor: a probe that never connected counts as down, not as healthy', () => {
  const hours = history({ recent: [{ n: 0, ok: 0, failed: 0 }, { n: 0, ok: 0, failed: 0 }, { n: 0, ok: 0, failed: 0 }] });
  const result = evaluateAnchor({ series: anchorSeries(hours), nowHour: NOW, probe: { status: 'Never Connected' }, th });
  assert.equal(result.kind, 'disconnect');
});

test('anchor: with no probe status (backfill) a gap counts as a disconnect', () => {
  const hours = history({ recent: [null, null, null] });
  assert.equal(evaluateAnchor({ series: anchorSeries(hours), nowHour: NOW, probe: null, th }).kind, 'disconnect');
});

test('anchor: several series spiking make one alert listing each series', () => {
  const spike = { rttMedian: 500 };
  const series = [
    ...anchorSeries(history({ recent: [spike, spike, spike] }), 'm1'),
    { key: 'm2', label: 'B-root (v6)', hours: history({ recent: [spike, spike, spike] }) },
  ];
  const result = evaluateAnchor({ series, nowHour: NOW, probe: { status: 'Connected' }, th });
  assert.equal(result.kind, 'rtt_spike');
  assert.equal(result.affected.length, 2);
});

test('anchor: a healthy probe does not fire', () => {
  const result = evaluateAnchor({ series: anchorSeries(history({})), nowHour: NOW, probe: { status: 'Connected' }, th });
  assert.equal(result.firing, false);
});

const summary = (over) => ({ type: 'ping', probesReported: 54, okCount: 54, failCount: 0, medianRtt: 100, asns: [], ...over });

test('run: nothing reported is a country-level no_results alert', () => {
  const alerts = evaluateRun({ summary: summary({ probesReported: 0, okCount: 0 }), baseline: { probes: 54 }, th });
  assert.deepEqual(alerts.map((a) => [a.level, a.kind]), [['country', 'no_results']]);
});

test('run: a stopped measurement raises nothing', () => {
  assert.deepEqual(evaluateRun({ summary: summary({ probesReported: 0 }), measurementOngoing: false, th }), []);
});

test('run: far fewer probes than usual is low participation', () => {
  const alerts = evaluateRun({ summary: summary({ probesReported: 20, okCount: 20 }), baseline: { probes: 54 }, th });
  assert.equal(alerts[0].kind, 'low_participation');
});

test('run: failures need enough probes, and per-ASN alerts need enough probes in the ASN', () => {
  const few = evaluateRun({ summary: summary({ probesReported: 4, okCount: 0, failCount: 4 }), th });
  assert.equal(few.length, 0);
  const asns = [{ asn: 58224, reported: 7, ok: 1 }, { asn: 12880, reported: 2, ok: 0 }];
  const alerts = evaluateRun({ summary: summary({ probesReported: 20, okCount: 15, failCount: 5, asns }), th });
  assert.deepEqual(alerts.map((a) => [a.level, a.asn]), [['asn', 58224]]);
});

test('run: a lower minAsnProbes lets small networks alert', () => {
  const asns = [{ asn: 12880, reported: 2, ok: 0 }];
  const custom = resolveThresholds({ minAsnProbes: 2 });
  const alerts = evaluateRun({ summary: summary({ asns }), th: custom });
  assert.deepEqual(alerts.map((a) => a.asn), [12880]);
});

test('run: ping median RTT far above the baseline is an RTT alert', () => {
  const alerts = evaluateRun({ summary: summary({ medianRtt: 600 }), baseline: { probes: 54, rtt: 150 }, th });
  assert.equal(alerts[0].kind, 'rtt_spike');
});

test('episodes: open, update, hold and close', () => {
  assert.equal(decideEpisode({ open: false, firing: true, nowMs: 0, neededMs: 1 }).action, 'open');
  assert.equal(decideEpisode({ open: true, firing: true, nowMs: 0, neededMs: 1 }).action, 'update');
  assert.equal(decideEpisode({ open: false, firing: false, nowMs: 0, neededMs: 1 }).action, 'none');
  assert.equal(decideEpisode({ open: true, firing: false, lastFiringMs: 0, nowMs: HOUR_MS, neededMs: 2 * HOUR_MS }).action, 'hold');
  assert.equal(decideEpisode({ open: true, firing: false, lastFiringMs: 0, nowMs: 2 * HOUR_MS, neededMs: 2 * HOUR_MS }).action, 'close');
});
