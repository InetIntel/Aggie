'use strict';

// Turns raw Atlas results into one observation per probe run:
//   { probeId, ts, ok, rtt, sent, rcvd, resolvers?, answers? }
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

function parseResults(type, rows) {
  const parse = type === 'dns' ? parseDns : parsePing;
  return rows
    .filter((row) => row && row.prb_id !== undefined && row.timestamp !== undefined)
    .map(parse);
}

module.exports = { decodeDnsAnswer, parsePing, parseDns, parseResults };
