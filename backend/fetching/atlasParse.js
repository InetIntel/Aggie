'use strict';

const net = require('net');
const tls = require('tls');
const { X509Certificate } = require('crypto');
const { median } = require('./atlasSummary');

// Turns raw Atlas results into one observation per probe run:
//   { probeId, ts, ok, rtt, ... }  plus fields that depend on the measurement type
// ts is in seconds. rtt is in ms, or null when nothing came back.

// ---- DNS packet (just enough to read the rcode and the A/AAAA answers) ----

function skipName(buf, offset) {
  let pos = offset;
  while (pos < buf.length) {
    const len = buf[pos];
    if (len === 0) return pos + 1;
    if ((len & 0xc0) === 0xc0) return pos + 2; // compression pointer ends the name
    pos += len + 1;
  }
  throw new Error('truncated DNS name');
}

function formatIPv6(bytes) {
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  return groups.join(':').replace(/(^|:)(0(:|$)){2,}/, '::');
}

function decodeDnsAnswer(abuf) {
  if (!abuf) return null;
  try {
    const buf = Buffer.from(abuf, 'base64');
    if (buf.length < 12) return null;
    const rcode = buf[3] & 0x0f;
    const qd = buf.readUInt16BE(4);
    const an = buf.readUInt16BE(6);
    let pos = 12;
    for (let i = 0; i < qd; i += 1) pos = skipName(buf, pos) + 4;

    const answers = [];
    for (let i = 0; i < an; i += 1) {
      pos = skipName(buf, pos);
      const type = buf.readUInt16BE(pos);
      const rdlen = buf.readUInt16BE(pos + 8);
      const rdata = buf.subarray(pos + 10, pos + 10 + rdlen);
      if (type === 1 && rdlen === 4) answers.push([...rdata].join('.'));
      else if (type === 28 && rdlen === 16) answers.push(formatIPv6(rdata));
      pos += 10 + rdlen;
    }
    return { rcode, answers };
  } catch (error) {
    return null;
  }
}

// ---- ping ----

function parsePing(row) {
  const rcvd = Number(row.rcvd) || 0;
  const sent = Number(row.sent) || 0;
  // Atlas reports -1 for min/avg/max when nothing came back.
  const rtt = rcvd > 0 && typeof row.avg === 'number' && row.avg >= 0 ? row.avg : null;
  return {
    probeId: row.prb_id,
    ts: row.timestamp,
    ok: rcvd > 0,
    rtt,
    sent,
    rcvd,
  };
}

// ---- DNS ----

function resolverOutcome(entry) {
  if (entry.error) {
    if (entry.error.timeout !== undefined) return { outcome: 'timeout' };
    return { outcome: 'error' };
  }
  const result = entry.result || {};
  const decoded = decodeDnsAnswer(result.abuf);
  if (!decoded) return { outcome: 'error', rt: result.rt };
  if (decoded.rcode !== 0) return { outcome: `rcode${decoded.rcode}`, rt: result.rt, rcode: decoded.rcode };
  if (decoded.answers.length === 0) return { outcome: 'noanswer', rt: result.rt };
  return { outcome: 'ok', rt: result.rt, answers: decoded.answers };
}

function parseDns(row) {
  const entries = Array.isArray(row.resultset) ? row.resultset : (row.result ? [row] : []);
  const resolvers = entries.map((entry) => ({
    resolver: entry.dst_addr || null,
    ...resolverOutcome(entry),
  }));
  const good = resolvers.filter((resolver) => resolver.outcome === 'ok');
  const rts = good.map((resolver) => resolver.rt).filter((rt) => typeof rt === 'number');
  return {
    probeId: row.prb_id,
    ts: row.timestamp,
    // A probe-run is good when any of its resolvers answered the question.
    ok: good.length > 0,
    rtt: rts.length ? Math.min(...rts) : null,
    resolvers,
    answers: [...new Set(good.flatMap((resolver) => resolver.answers))],
  };
}

// ---- HTTP ----

function parseHttp(row) {
  const entry = (Array.isArray(row.result) ? row.result[0] : null) || {};
  const status = typeof entry.res === 'number' ? entry.res : null;
  const ok = status !== null && status >= 200 && status < 400;
  return {
    probeId: row.prb_id,
    ts: row.timestamp,
    ok,
    rtt: ok && typeof entry.rt === 'number' ? entry.rt : null,
    outcome: status === null ? 'noresponse' : `http${status}`,
  };
}

// ---- NTP ----

function parseNtp(row) {
  const replies = (Array.isArray(row.result) ? row.result : []).filter((r) => typeof r.rtt === 'number');
  return {
    probeId: row.prb_id,
    ts: row.timestamp,
    ok: replies.length > 0,
    // Atlas gives NTP round trips in seconds.
    rtt: replies.length ? median(replies.map((r) => r.rtt * 1000)) : null,
  };
}

// ---- SSL certificate ----

let defaultRoots = null;
const systemRoots = () => {
  if (!defaultRoots) defaultRoots = tls.rootCertificates.map((pem) => new X509Certificate(pem));
  return defaultRoots;
};

const signedBy = (cert, issuer) => {
  try {
    return cert.checkIssued(issuer) && cert.verify(issuer.publicKey);
  } catch (error) {
    return false;
  }
};

// True when the leaf leads to a trusted root through the other certificates sent.
// Servers do not always send the chain in order, so the next issuer is looked up.
function chainsToRoot(chain, roots) {
  const unused = chain.slice(1);
  let current = chain[0];
  while (current) {
    const cert = current;
    if (roots.some((root) => root.fingerprint256 === cert.fingerprint256 || signedBy(cert, root))) return true;
    const index = unused.findIndex((issuer) => signedBy(cert, issuer));
    current = index === -1 ? null : unused.splice(index, 1)[0];
  }
  return false;
}

// Problems with the certificate a probe received, judged at the time it was received.
function certificateProblems({ chain, host, ts, roots }) {
  const leaf = chain[0];
  const at = ts * 1000;
  const problems = [];
  if (at > Date.parse(leaf.validTo)) problems.push('expired');
  if (at < Date.parse(leaf.validFrom)) problems.push('not_yet_valid');
  // A measurement aimed at a bare address says nothing about which name to expect.
  if (host && !net.isIP(host) && !leaf.checkHost(host)) problems.push('name_mismatch');
  if (chain.length === 1 && signedBy(leaf, leaf)) problems.push('self_signed');
  else if (!chainsToRoot(chain, roots)) problems.push('untrusted');
  return problems;
}

// ok means a certificate came back. Whether it is a good one is in certProblems.
function parseSslcert(row, { roots } = {}) {
  const base = { probeId: row.prb_id, ts: row.timestamp };
  const pems = Array.isArray(row.cert) ? row.cert : [];
  if (!pems.length) {
    return { ...base, ok: false, rtt: null, outcome: row.alert ? 'tls_alert' : 'no_connection' };
  }
  let chain;
  try {
    chain = pems.map((pem) => new X509Certificate(pem));
  } catch (error) {
    return { ...base, ok: false, rtt: null, outcome: 'unreadable_certificate' };
  }
  const leaf = chain[0];
  const problems = certificateProblems({
    chain, host: row.dst_name, ts: row.timestamp, roots: roots || systemRoots(),
  });
  return {
    ...base,
    ok: true,
    rtt: typeof row.rt === 'number' ? row.rt : null,
    outcome: problems.length ? 'invalid_certificate' : 'ok',
    certProblems: problems,
    cert: {
      fingerprint: leaf.fingerprint256,
      subject: String(leaf.subject || '').replace(/\n/g, ', '),
      issuer: String(leaf.issuer || '').replace(/\n/g, ', '),
      validTo: Number.isNaN(Date.parse(leaf.validTo)) ? null : new Date(leaf.validTo).toISOString(),
    },
  };
}

// What a measurement points at. DNS is named by the query, ping by address, the rest by host.
function targetOf(meta) {
  if (meta.type === 'dns') return meta.query_argument;
  if (meta.type === 'ping') return meta.target_ip || meta.target;
  return meta.target || meta.target_ip;
}

const PARSERS = {
  ping: parsePing,
  dns: parseDns,
  sslcert: parseSslcert,
  http: parseHttp,
  ntp: parseNtp,
};

// The measurement types a feed can follow.
const MEASUREMENT_TYPES = Object.keys(PARSERS);

function parseResults(type, rows, options) {
  const parse = PARSERS[type] || parsePing;
  return rows
    .filter((row) => row && row.prb_id !== undefined && row.timestamp !== undefined)
    .map((row) => parse(row, options));
}

module.exports = {
  MEASUREMENT_TYPES, decodeDnsAnswer, parsePing, parseDns, parseHttp, parseNtp, parseSslcert, parseResults, targetOf,
};
