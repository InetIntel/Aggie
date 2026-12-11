const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('./atlasApi');

const response = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => headers[name.toLowerCase()] },
  json: async () => body,
});
const noWait = async () => {};

test.beforeEach(() => api.clearProbeCache());

test('fetchResults builds the query with probe_ids and returns the plain array', async () => {
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return response(200, [{ prb_id: 1 }]); };
  const rows = await api.fetchResults(1001, { start: 10, stop: 20, probeIds: [7648] }, { fetchImpl, wait: noWait });
  assert.equal(rows.length, 1);
  const url = new URL(calls[0]);
  assert.equal(url.pathname, '/api/v2/measurements/1001/results/');
  assert.equal(url.searchParams.get('probe_ids'), '7648');
  assert.equal(url.searchParams.get('start'), '10');
});

test('a 5xx is retried, then succeeds', async () => {
  let n = 0;
  const fetchImpl = async () => (++n < 3 ? response(503, {}) : response(200, { id: 5 }));
  const meta = await api.fetchMeasurementMeta(5, { fetchImpl, wait: noWait });
  assert.equal(meta.id, 5);
  assert.equal(n, 3);
});

test('a 429 is not retried and carries Retry-After', async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; return response(429, {}, { 'retry-after': '30' }); };
  await assert.rejects(api.fetchMeasurementMeta(5, { fetchImpl, wait: noWait }), (error) => {
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterSeconds, 30);
    return true;
  });
  assert.equal(n, 1);
});

test('a 404 is not retried', async () => {
  let n = 0;
  const fetchImpl = async () => { n += 1; return response(404, {}); };
  await assert.rejects(api.fetchMeasurementMeta(5, { fetchImpl, wait: noWait }), (e) => e.status === 404);
  assert.equal(n, 1);
});

test('fetchProbes uses asn_v4 then asn_v6, caches, and marks unknown probes', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return response(200, { results: [
      { id: 1, asn_v4: 100, country_code: 'IR', status: { name: 'Connected' } },
      { id: 2, asn_v4: null, asn_v6: 200, country_code: 'IR', status: { name: 'Disconnected' } },
    ] });
  };
  const first = await api.fetchProbes([1, 2, 3], { fetchImpl, wait: noWait });
  assert.equal(first.get(1).asn, 100);
  assert.equal(first.get(2).asn, 200);
  assert.equal(first.get(3).asn, null);
  await api.fetchProbes([1, 2, 3], { fetchImpl, wait: noWait });
  assert.equal(calls, 1);
});

test('fetchProbe keeps status and tags', async () => {
  const fetchImpl = async () => response(200, {
    id: 7648, asn_v4: 204203, is_anchor: true, description: 'Sepehr-DataCenter',
    status: { name: 'Connected' }, tags: [{ slug: 'system-resolves-a-correctly' }],
  });
  const probe = await api.fetchProbe(7648, { fetchImpl, wait: noWait });
  assert.deepEqual([probe.asn, probe.status, probe.isAnchor], [204203, 'Connected', true]);
  assert.deepEqual(probe.tags, ['system-resolves-a-correctly']);
});
