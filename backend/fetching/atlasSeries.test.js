const test = require('node:test');
const assert = require('node:assert/strict');
const { HOUR_MS, hourStart, foldHourly, buildChart } = require('./atlasSeries');

const T0 = 1_700_000_000 - (1_700_000_000 % 3600); // an hour boundary, in seconds

test('foldHourly buckets by hour and leaves failures out of the RTT numbers', () => {
  const observations = [
    { ts: T0 + 10, ok: true, rtt: 80 },
    { ts: T0 + 300, ok: true, rtt: 100 },
    { ts: T0 + 600, ok: false, rtt: null },
    { ts: T0 + 3600 + 5, ok: true, rtt: 90 },
  ];
  const hours = foldHourly(observations);
  assert.equal(hours.length, 2);
  assert.equal(hours[0].hour.getTime(), T0 * 1000);
  assert.deepEqual([hours[0].n, hours[0].ok, hours[0].failed], [3, 2, 1]);
  assert.equal(hours[0].rttMedian, 90);
  assert.equal(hours[0].rttMax, 100);
  assert.equal(hours[1].rttMedian, 90);
});

test('an hour with only failures has no RTT', () => {
  const [hour] = foldHourly([{ ts: T0, ok: false, rtt: null }]);
  assert.equal(hour.rttMedian, null);
  assert.equal(hour.failed, 1);
});

test('hourStart rounds down to the hour in ms', () => {
  assert.equal(hourStart(T0 + 1234), T0 * 1000);
});

test('buildChart puts affected series first, caps the series and trims to 14 days', () => {
  const nowMs = T0 * 1000;
  const mkHours = (count) => Array.from({ length: count }, (_, i) => ({
    hour: new Date(nowMs - i * HOUR_MS), n: 3, failed: 0, rttMedian: 50 + i,
  }));
  const series = Array.from({ length: 9 }, (_, i) => ({ key: `m${i}`, label: `S${i}`, hours: mkHours(24 * 20) }));
  const chart = buildChart({ series, anchorMs: nowMs, affectedKeys: ['m8'], alertStartMs: nowMs - HOUR_MS });
  assert.equal(chart.series.length, 6);
  assert.equal(chart.series[0].key, 'm8');
  assert.ok(chart.series[0].points.length <= 24 * 14 + 1);
  assert.equal(chart.alertStartMs, nowMs - HOUR_MS);
});
