'use strict';

// Boils the results of one measurement run down to a summary.

function median(values) {
  const sorted = values.filter((v) => typeof v === 'number' && !Number.isNaN(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// A run is a fixed slot counted from the measurement's start_time.
function bucketBounds(meta, index) {
  const start = meta.start_time + index * meta.interval;
  return { start, end: start + meta.interval };
}

function bucketIndexFor(meta, ts) {
  return Math.floor((ts - meta.start_time) / meta.interval);
}

// One result per probe; if a probe reported twice, the later one wins.
function latestPerProbe(observations) {
  const byProbe = new Map();
  observations.forEach((obs) => {
    const prev = byProbe.get(obs.probeId);
    if (!prev || obs.ts >= prev.ts) byProbe.set(obs.probeId, obs);
  });
  return [...byProbe.values()];
}

// probes: Map of probe id -> { asn }
function summarizeBucket({ observations, probes = new Map(), type }) {
  const perProbe = latestPerProbe(observations);
  const okCount = perProbe.filter((obs) => obs.ok).length;

  const asnRows = new Map();
  perProbe.forEach((obs) => {
    const asn = (probes.get(obs.probeId) || {}).asn || null;
    const key = asn === null ? 'unknown' : String(asn);
    const row = asnRows.get(key) || { asn, reported: 0, ok: 0 };
    row.reported += 1;
    if (obs.ok) row.ok += 1;
    asnRows.set(key, row);
  });

  const summary = {
    type,
    probesReported: perProbe.length,
    okCount,
    failCount: perProbe.length - okCount,
    successRate: perProbe.length ? okCount / perProbe.length : null,
    medianRtt: median(perProbe.filter((obs) => obs.ok).map((obs) => obs.rtt)),
    asns: [...asnRows.values()].sort((a, b) => b.reported - a.reported),
    failedProbes: perProbe
      .filter((obs) => !obs.ok)
      .map((obs) => ({ probeId: obs.probeId, asn: (probes.get(obs.probeId) || {}).asn || null })),
  };

  if (type === 'dns') {
    const outcomes = {};
    const answerCounts = {};
    perProbe.forEach((obs) => {
      (obs.resolvers || []).forEach((resolver) => {
        outcomes[resolver.outcome] = (outcomes[resolver.outcome] || 0) + 1;
      });
      (obs.answers || []).forEach((address) => {
        answerCounts[address] = (answerCounts[address] || 0) + 1;
      });
    });
    const answers = Object.entries(answerCounts)
      .map(([address, count]) => ({ address, count }))
      .sort((a, b) => b.count - a.count);
    summary.resolverOutcomes = outcomes;
    summary.answers = answers;
    // The most common answer counts as the expected one.
    summary.expectedAnswer = answers.length ? answers[0].address : null;
    summary.differentAnswers = answers.slice(1);
  }

  if (type === 'sslcert') {
    const invalid = (obs) => obs.ok && (obs.certProblems || []).length > 0;
    const problems = {};
    const certs = new Map();
    perProbe.filter((obs) => obs.ok).forEach((obs) => {
      (obs.certProblems || []).forEach((name) => { problems[name] = (problems[name] || 0) + 1; });
      if (!obs.cert) return;
      const seen = certs.get(obs.cert.fingerprint) || { ...obs.cert, problems: obs.certProblems || [], count: 0 };
      seen.count += 1;
      certs.set(obs.cert.fingerprint, seen);
    });
    summary.invalidCount = perProbe.filter(invalid).length;
    summary.certProblems = problems;
    summary.certs = [...certs.values()].sort((a, b) => b.count - a.count).slice(0, 5);
    summary.asns.forEach((row) => {
      row.invalid = perProbe
        .filter((obs) => invalid(obs) && ((probes.get(obs.probeId) || {}).asn || null) === row.asn)
        .length;
    });
  }

  if (type === 'sslcert' || type === 'http') {
    const outcomes = {};
    perProbe.forEach((obs) => { outcomes[obs.outcome] = (outcomes[obs.outcome] || 0) + 1; });
    summary.outcomes = outcomes;
  }
  return summary;
}

module.exports = { median, bucketBounds, bucketIndexFor, latestPerProbe, summarizeBucket };
