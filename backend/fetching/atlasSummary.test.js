const test = require('node:test');
const assert = require('node:assert/strict');
const { median, bucketBounds, bucketIndexFor, summarizeBucket } = require('./atlasSummary');

const probes = new Map([[1, { asn: 100 }], [2, { asn: 100 }], [3, { asn: 200 }]]);

test('median handles empty, odd and even lists', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([null, 5]), 5);
});

test('buckets are anchored on the measurement start', () => {
  const meta = { start_time: 1000, interval: 7200 };
  assert.deepEqual(bucketBounds(meta, 2), { start: 15400, end: 22600 });
  assert.equal(bucketIndexFor(meta, 15400), 2);
});

test('summarizeBucket counts probes, per-ASN and the median of good RTTs', () => {
  const observations = [
    { probeId: 1, ts: 10, ok: true, rtt: 100 },
    { probeId: 2, ts: 10, ok: false, rtt: null },
    { probeId: 3, ts: 10, ok: true, rtt: 300 },
    { probeId: 3, ts: 5, ok: false, rtt: null }, // earlier result for the same probe is ignored
  ];
  const summary = summarizeBucket({ observations, probes, type: 'ping' });
  assert.equal(summary.probesReported, 3);
  assert.equal(summary.okCount, 2);
  assert.equal(summary.failCount, 1);
  assert.equal(summary.medianRtt, 200);
  assert.deepEqual(summary.asns.find((a) => a.asn === 100), { asn: 100, reported: 2, ok: 1 });
  assert.deepEqual(summary.failedProbes, [{ probeId: 2, asn: 100 }]);
});

test('an empty run is a zero-probe summary, not an error', () => {
  const summary = summarizeBucket({ observations: [], probes, type: 'ping' });
  assert.equal(summary.probesReported, 0);
  assert.equal(summary.successRate, null);
});

test('DNS summaries keep resolver outcomes and treat the most common answer as expected', () => {
  const observations = [
    { probeId: 1, ts: 1, ok: true, rtt: 10, resolvers: [{ outcome: 'ok' }, { outcome: 'timeout' }], answers: ['1.1.1.1'] },
    { probeId: 2, ts: 1, ok: true, rtt: 10, resolvers: [{ outcome: 'ok' }], answers: ['1.1.1.1'] },
    { probeId: 3, ts: 1, ok: true, rtt: 10, resolvers: [{ outcome: 'ok' }], answers: ['9.9.9.9'] },
  ];
  const summary = summarizeBucket({ observations, probes, type: 'dns' });
  assert.deepEqual(summary.resolverOutcomes, { ok: 3, timeout: 1 });
  assert.equal(summary.expectedAnswer, '1.1.1.1');
  assert.deepEqual(summary.differentAnswers, [{ address: '9.9.9.9', count: 1 }]);
});
