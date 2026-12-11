const test = require('node:test');
const assert = require('node:assert/strict');
const AtlasChannel = require('./atlas');
const { targetOf } = require('../atlasParse');

const H = 3600;
const START = 1_700_000_000 - (1_700_000_000 % H); // a measurement that started on an hour boundary

// In-memory stand-in for the database.
function memoryStore() {
  const reports = [];
  const series = new Map();
  const warnings = [];
  const keyOf = (sourceId, key, probeId) => `${sourceId}|${key}|${probeId}`;
  const store = {
    reports,
    warnings,
    reportExists: async (guid) => reports.some((r) => r.guid === guid),
    findOpenAlerts: async (base) => reports.filter((r) => r.isOutageOngoing && r.metadata.rawAPIResponse.alertKeyBase === base),
    alertRanges: async (base, scope) => reports
      .filter((r) => r.metadata.rawAPIResponse.alertKeyBase === base && r.metadata.rawAPIResponse.scopeKey === scope)
      .map((r) => ({ start: r.outageStartedAt.getTime(), end: r.outageEndedAt ? r.outageEndedAt.getTime() : Infinity })),
    updateReport: async (guid, { fields = {}, raw = {} }) => {
      const report = reports.find((r) => r.guid === guid);
      Object.assign(report, fields);
      report.metadata.rawAPIResponse = { ...report.metadata.rawAPIResponse, ...raw };
      return true;
    },
    recentSummaries: async (base, before, limit) => reports
      .filter((r) => r.metadata.rawAPIResponse.summaryBase === base && r.metadata.rawAPIResponse.bucketStart < before)
      .map((r) => r.metadata.rawAPIResponse)
      .sort((a, b) => b.bucketStart - a.bucketStart)
      .slice(0, limit),
    latestSummary: async (sourceId, type) => {
      const all = reports.map((r) => r.metadata.rawAPIResponse)
        .filter((raw) => raw.kind === 'run_summary' && raw.measurementType === type);
      return all.sort((a, b) => b.bucketStart - a.bucketStart)[0] || null;
    },
    saveHours: async (sourceId, key, probeId, asn, hours) => {
      const map = series.get(keyOf(sourceId, key, probeId)) || new Map();
      hours.forEach((h) => map.set(h.hour.getTime(), h));
      series.set(keyOf(sourceId, key, probeId), map);
    },
    loadHours: async (sourceId, key, probeId, from, to) => [...(series.get(keyOf(sourceId, key, probeId)) || new Map()).values()]
      .filter((h) => h.hour >= from && h.hour <= to)
      .sort((a, b) => a.hour - b.hour),
    coverage: async (sourceId, key, probeId, from) => {
      const stored = [...(series.get(keyOf(sourceId, key, probeId)) || new Map()).values()].filter((h) => h.hour >= from);
      const last = stored.length ? new Date(Math.max(...stored.map((h) => h.hour.getTime()))) : null;
      return { count: stored.length, last };
    },
    logWarning: async (sourceId, message) => { warnings.push(message); },
  };
  return store;
}

// Collects what the channel enqueues the way the hooks would: as stored reports.
function attach(channel, store) {
  channel.enqueue = (post) => {
    store.reports.push({
      guid: post.platformID,
      content: post.content,
      isOutageEvent: post.isOutageEvent,
      isOutageOngoing: post.isOutageOngoing,
      outageStartedAt: post.outageStartedAt,
      outageEndedAt: post.outageEndedAt,
      asn: post.asn,
      metadata: { rawAPIResponse: post.raw },
    });
  };
  return channel;
}

const noPause = async () => {};

test('normalizeRows skips empty IDs and duplicates and keeps the type', () => {
  const rows = AtlasChannel.normalizeRows([
    { label: 'a', measurementId: 5, measurementType: 'dns' },
    { label: 'dup', measurementId: 5, measurementType: 'dns' },
    { label: 'empty' },
    { measurementId: 7, probeIds: [1] },
  ]);
  assert.deepEqual(rows.map((r) => [r.measurementId, r.measurementType, r.probeIds]), [[5, 'dns', []], [7, 'ping', [1]]]);
});

test('an empty measurement list is a channel that fetches nothing, not an error', async () => {
  const store = memoryStore();
  const channel = attach(new AtlasChannel({ sourceId: 's1', measurements: [], store, pause: noPause }), store);
  assert.deepEqual(await channel.fetch(), []);
});

// ---- all-probe measurement ----

function pingApi({ resultsByBucket, ongoing = true, failResults = false, probeInfo }) {
  return {
    fetchMeasurementMeta: async () => ({
      type: 'ping', interval: 2 * H, spread: 60, start_time: START, target_ip: '130.207.3.20',
      probes_scheduled: 60,
      status: { name: ongoing ? 'Ongoing' : 'Stopped' },
    }),
    fetchResults: async (id, { start }) => {
      if (failResults) throw new Error('Atlas request failed (503)');
      return resultsByBucket[Math.floor((start - START) / (2 * H))] || [];
    },
    fetchProbes: async (ids) => new Map(ids.map((id) => [id, { id, asn: id < 100 ? 58224 : 44244, ...(probeInfo ? probeInfo(id) : {}) }])),
  };
}

const okRun = (bucket, count = 20) => Array.from({ length: count }, (_, i) => ({
  prb_id: i + 1, timestamp: START + bucket * 2 * H + 30, sent: 1, rcvd: 1, avg: 100 + i,
}));

function summaryChannel(api, store, extra = {}) {
  const now = new Date((START + 10 * 2 * H) * 1000);
  return attach(new AtlasChannel({
    sourceId: 's1',
    measurements: [{ label: 'IODA ping', measurementId: 231951518, measurementType: 'ping' }],
    api, store, now: () => now, pause: noPause, ...extra,
  }), store);
}

test('summary: every completed run is saved once, and re-polling adds nothing', async () => {
  const store = memoryStore();
  const resultsByBucket = { 8: okRun(8), 9: okRun(9) };
  const channel = summaryChannel(pingApi({ resultsByBucket }), store);
  const first = await channel.fetch();
  const summaries = store.reports.filter((r) => r.metadata.rawAPIResponse.kind === 'run_summary');
  assert.ok(summaries.length >= 2);
  assert.ok(summaries.every((r) => r.isOutageEvent === false));
  assert.ok(first.length >= 2);

  const before = store.reports.length;
  await channel.fetch();
  assert.equal(store.reports.length, before);
});

test('summary: a run with no results is saved as zero probes and raises one country alert that closes when probes return', async () => {
  const store = memoryStore();
  // Buckets 8 normal, 9 silent, then results return in bucket 10 on a later poll.
  const resultsByBucket = { 7: okRun(7), 8: okRun(8), 9: [] };
  const channel = summaryChannel(pingApi({ resultsByBucket }), store);
  await channel.fetch();

  const silent = store.reports.find((r) => r.metadata.rawAPIResponse.bucketStart === START + 9 * 2 * H
    && r.metadata.rawAPIResponse.kind === 'run_summary');
  assert.equal(silent.metadata.rawAPIResponse.summary.probesReported, 0);

  const alerts = store.reports.filter((r) => r.isOutageEvent);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].metadata.rawAPIResponse.kind, 'no_results');
  assert.equal(alerts[0].isOutageOngoing, true);
  assert.equal(alerts[0].asn, undefined);

  // One normal run is not enough to close it...
  const afterOne = new Date((START + 11 * 2 * H) * 1000);
  const api2 = pingApi({ resultsByBucket: { ...resultsByBucket, 10: okRun(10) } });
  await summaryChannel(api2, store, { now: () => afterOne }).fetch();
  assert.equal(alerts[0].isOutageOngoing, true);

  // ...a second one is.
  const afterTwo = new Date((START + 12 * 2 * H) * 1000);
  const api3 = pingApi({ resultsByBucket: { ...resultsByBucket, 10: okRun(10), 11: okRun(11) } });
  await summaryChannel(api3, store, { now: () => afterTwo }).fetch();
  assert.equal(alerts[0].isOutageOngoing, false);
  assert.equal(alerts[0].outageEndedAt.getTime(), (START + 10 * 2 * H) * 1000);
});

test('summary: probes outside the feed country are ignored', async () => {
  const store = memoryStore();
  const probeInfo = (id) => ({ countryCode: id <= 10 ? 'IR' : 'DE' });
  const channel = summaryChannel(pingApi({ resultsByBucket: { 9: okRun(9, 20) }, probeInfo }), store);
  await channel.fetch();
  const summary = store.reports.find((r) => r.metadata.rawAPIResponse.bucketStart === START + 9 * 2 * H);
  assert.equal(summary.metadata.rawAPIResponse.summary.probesReported, 10);
});

test('summary: a measurement with no fixed probe list is refused with a warning', async () => {
  const store = memoryStore();
  const api = pingApi({ resultsByBucket: {} });
  const meta = api.fetchMeasurementMeta;
  api.fetchMeasurementMeta = async () => ({ ...(await meta()), probes_scheduled: null, participant_count: null });
  const channel = summaryChannel(api, store);
  assert.deepEqual(await channel.fetch(), []);
  assert.equal(store.reports.length, 0);
  assert.match(store.warnings[0], /no fixed set of probes/);
});

test('summary: one poll never goes through more than 24 runs', () => {
  const channel = new AtlasChannel({ sourceId: 's1', measurements: [], store: memoryStore(), lastTimestamp: new Date(START * 1000) });
  const meta = { start_time: START, interval: 240, spread: 0 };
  const buckets = channel.planBuckets(meta, START + 30 * 24 * H);
  assert.equal(buckets.length, 24);
});

test('summary: a stopped measurement never raises a silence alert', async () => {
  const store = memoryStore();
  const channel = summaryChannel(pingApi({ resultsByBucket: {}, ongoing: false }), store);
  await channel.fetch();
  assert.equal(store.reports.filter((r) => r.isOutageEvent).length, 0);
});

test('summary: a failed API call makes no report, no alert, no cursor move, and warns once', async () => {
  const store = memoryStore();
  let cursor = null;
  const channel = summaryChannel(pingApi({ failResults: true }), store, { onFetch: async (d) => { cursor = d; } });
  assert.deepEqual(await channel.fetch(), []);
  await channel.fetch();
  assert.equal(store.reports.length, 0);
  assert.equal(cursor, null);
  assert.equal(store.warnings.length, 1);
});

test('summary: a network with enough failing probes gets its own ASN alert; watched ASNs restrict them', async () => {
  const store = memoryStore();
  // 10 probes in ASN 58224 (ids < 100) all fail, 10 in ASN 44244 succeed.
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({ prb_id: i + 1, timestamp: START + 9 * 2 * H + 5, sent: 1, rcvd: 0, avg: -1 })),
    ...Array.from({ length: 10 }, (_, i) => ({ prb_id: 101 + i, timestamp: START + 9 * 2 * H + 5, sent: 1, rcvd: 1, avg: 90 })),
  ];
  const channel = summaryChannel(pingApi({ resultsByBucket: { 9: rows } }), store);
  await channel.fetch();
  const asnAlerts = store.reports.filter((r) => r.isOutageEvent && r.asn);
  assert.deepEqual(asnAlerts.map((r) => r.asn), ['as58224']);

  const store2 = memoryStore();
  const watched = summaryChannel(pingApi({ resultsByBucket: { 9: rows } }), store2, { asns: [44244] });
  await watched.fetch();
  assert.equal(store2.reports.filter((r) => r.isOutageEvent && r.asn).length, 0);
});

// ---- anchor ----

const NOW_SEC = START + 400 * H;
const NOW_HOUR = (Math.floor(NOW_SEC / H) * H - H) * 1000;

function anchorChannel({ store, probe, results = [], now = NOW_SEC, extra = {} }) {
  const api = {
    fetchProbe: async () => probe,
    fetchResults: async () => results,
  };
  return attach(new AtlasChannel({
    sourceId: 's1',
    measurements: [
      { label: 'K-root (v4)', measurementId: 1001, probeIds: [7648], af: 4, target: 'k.root-servers.net' },
      { label: 'B-root (v4)', measurementId: 1010, probeIds: [7648], af: 4, target: 'b.root-servers.net' },
    ],
    api, store, now: () => new Date(now * 1000), pause: noPause, ...extra,
  }), store);
}

// 8 days of healthy hourly history for both series, ending `gapHours` before the last complete hour.
async function seedHistory(store, { gapHours = 0, rtt = 80 } = {}) {
  const hours = [];
  for (let i = 8 * 24 - 1; i >= gapHours; i -= 1) {
    hours.push({ hour: new Date(NOW_HOUR - i * H * 1000), n: 15, ok: 15, failed: 0, rttMedian: rtt, rttP95: rtt, rttMax: rtt, rttMin: rtt });
  }
  await store.saveHours('s1', 'm1001', 7648, 204203, hours);
  await store.saveHours('s1', 'm1010', 7648, 204203, hours);
}

const connected = { id: 7648, asn: 204203, status: 'Connected', description: 'Sepehr-DataCenter', tags: ['system-resolves-a-correctly'] };

test('anchor: a healthy probe raises nothing', async () => {
  const store = memoryStore();
  await seedHistory(store);
  const channel = anchorChannel({ store, probe: connected });
  assert.deepEqual(await channel.fetch(), []);
});

test('anchor: the probe going quiet while Disconnected raises one AS alert, and it closes after recovery', async () => {
  const store = memoryStore();
  await seedHistory(store, { gapHours: 4 }); // nothing for the last 4 hours
  const channel = anchorChannel({ store, probe: { ...connected, status: 'Disconnected' } });
  const posts = await channel.fetch();
  assert.equal(posts.length, 1);
  const raw = posts[0].raw;
  assert.equal(raw.kind, 'disconnect');
  assert.equal(posts[0].asn, 'as204203');
  assert.equal(posts[0].isAsnScoped, true);
  assert.match(posts[0].content, /AS204203/);
  assert.equal(raw.links.builtins4, 'https://atlas.ripe.net/probes/7648/results/builtins4');
  assert.deepEqual(raw.dns.probeTags.resolvesA, true);
  assert.ok(raw.chart.series.length > 0);

  // Polling again does not create a second alert.
  await channel.fetch();
  assert.equal(store.reports.filter((r) => r.isOutageEvent).length, 1);

  // The probe comes back: healthy hours are saved, and after two good hours the alert closes.
  const later = NOW_SEC + 3 * H;
  const fresh = [];
  for (let i = 0; i < 3 * 60; i += 5) fresh.push({ prb_id: 7648, timestamp: later - 3 * H + i * 60, sent: 3, rcvd: 3, avg: 80 });
  const back = anchorChannel({ store, probe: connected, results: fresh, now: later });
  await back.fetch();
  const alert = store.reports.find((r) => r.isOutageEvent);
  assert.equal(alert.isOutageOngoing, false);
});

test('anchor: a sustained RTT rise is an rtt_spike naming the series, factor and baseline', async () => {
  const store = memoryStore();
  await seedHistory(store);
  const spikeRows = [];
  for (let h = 3; h >= 1; h -= 1) {
    for (let i = 0; i < 10; i += 1) spikeRows.push({ prb_id: 7648, timestamp: NOW_SEC - h * H - 3600 + i * 300, sent: 3, rcvd: 3, avg: 560 });
  }
  const channel = anchorChannel({ store, probe: connected, results: spikeRows });
  const posts = await channel.fetch();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].raw.kind, 'rtt_spike');
  assert.match(posts[0].content, /RTT up to 560 ms on (K|B)-root \(v4\)/);
  assert.ok(posts[0].raw.affected[0].factor > 6);
  assert.equal(posts[0].raw.affected[0].baseline, 80);
});

test('anchor: a failed fetch skips the probe, so it can never look like a gap', async () => {
  const store = memoryStore();
  await seedHistory(store, { gapHours: 4 });
  const channel = anchorChannel({ store, probe: { ...connected, status: 'Disconnected' } });
  channel.api.fetchResults = async () => { throw new Error('boom'); };
  assert.deepEqual(await channel.fetch(), []);
  assert.equal(store.reports.length, 0);
  assert.equal(store.warnings.length, 1);
});

test('anchor: ASNs outside the watched list are ingested but never alert', async () => {
  const store = memoryStore();
  await seedHistory(store, { gapHours: 4 });
  const channel = anchorChannel({ store, probe: { ...connected, status: 'Disconnected' }, extra: { asns: [999] } });
  assert.deepEqual(await channel.fetch(), []);
});

test('texts: anchor alert headline names the AS, peak and target', () => {
  const text = AtlasChannel.describeAnchorAlert({
    asn: 204203,
    evaluation: { kind: 'rtt_spike', affected: [{ label: 'Google (v6)', spike: { peak: 584, baseline: 80, factor: 7.3 } }] },
  });
  assert.equal(text, 'RIPE Atlas anchor AS204203: RTT up to 584 ms on Google (v6), 7.3x the usual 80 ms');
});

test('anchor: a series with no history is filled with its baseline window on the first poll', async () => {
  const store = memoryStore();
  const starts = [];
  const channel = anchorChannel({ store, probe: connected });
  channel.api.fetchResults = async (id, { start }) => { starts.push(start); return []; };
  await channel.fetch();
  assert.ok(starts.some((start) => start <= NOW_HOUR / 1000 - 7 * 24 * 3600));
});

test('anchor: after downtime the poll starts from the last stored hour, not 3 hours back', async () => {
  const store = memoryStore();
  await seedHistory(store, { gapHours: 10 });
  const starts = [];
  const channel = anchorChannel({ store, probe: connected });
  channel.api.fetchResults = async (id, { start }) => { starts.push(start); return []; };
  await channel.fetch();
  assert.ok(Math.min(...starts) <= (NOW_HOUR - 10 * H * 1000) / 1000);
});

test('anchor: a stopped measurement is skipped instead of reading as a disconnect', async () => {
  const store = memoryStore();
  await seedHistory(store, { gapHours: 6 });
  const channel = anchorChannel({ store, probe: { ...connected, status: 'Disconnected' } });
  channel.api.fetchMeasurementMeta = async () => ({ status: { name: 'Stopped' } });
  assert.deepEqual(await channel.fetch(), []);
});

test('anchor: a probe that returns nothing for a measurement is reported after two polls', async () => {
  const store = memoryStore();
  const channel = anchorChannel({ store, probe: connected, results: [] });
  await channel.fetch();
  assert.equal(store.warnings.length, 0);
  await channel.fetch();
  assert.match(store.warnings[0], /no results for measurement 1001/);
});

test('anchor: a DNS row is read as DNS results, not as pings', async () => {
  const store = memoryStore();
  const dnsRow = {
    prb_id: 7648, timestamp: NOW_SEC - 1800,
    resultset: [{ dst_addr: '1.1.1.1', result: { rt: 20, abuf: 'KCaBgAABAAEAAAABBGlvZGEEbGl2ZQAAAQABwAwAAQABAAA4QAAExjEXkAAAKQTQAAAAAAAJAAMABWZyYTE1' } }],
  };
  const channel = anchorChannel({ store, probe: connected, results: [dnsRow], extra: {
    measurements: [{ label: 'DNS', measurementId: 5555, measurementType: 'dns', probeIds: [7648] }],
  } });
  await channel.fetch();
  const hours = await store.loadHours('s1', 'm5555', 7648, new Date(0), new Date(NOW_SEC * 1000));
  assert.ok(hours[0].ok > 0);
  assert.equal(hours[0].failed, 0);
});

test('every supported type keeps its own type in a saved row', () => {
  const rows = AtlasChannel.normalizeRows(['ping', 'dns', 'sslcert', 'http', 'ntp', 'traceroute']
    .map((measurementType, i) => ({ measurementId: i + 1, measurementType })));
  assert.deepEqual(rows.map((r) => r.measurementType), ['ping', 'dns', 'sslcert', 'http', 'ntp', 'ping']);
});

test('SSL and HTTP targets are named by host, ping by address', () => {
  const meta = { target: 'www.example.com', target_ip: '192.0.2.20' };
  assert.equal(targetOf({ ...meta, type: 'sslcert' }), 'www.example.com');
  assert.equal(targetOf({ ...meta, type: 'http' }), 'www.example.com');
  assert.equal(targetOf({ ...meta, type: 'ping' }), '192.0.2.20');
});

test('a measurement that runs every 15 minutes has runs due, on a new feed and between polls', () => {
  const meta = { start_time: START, interval: 900 };
  const now = START + 100 * 900;
  const fresh = new AtlasChannel({ sourceId: 's1', measurements: [], store: {} });
  assert.ok(fresh.planBuckets(meta, now).length >= 2);
  const polled = new AtlasChannel({ sourceId: 's1', measurements: [], store: {}, lastTimestamp: new Date((now - 900) * 1000) });
  const due = polled.planBuckets(meta, now);
  // The newest run that became ready since the last poll is included.
  assert.equal(due[due.length - 1], Math.floor((now - 45 * 60 - START) / 900));
  assert.ok(due.length >= 2);
});
