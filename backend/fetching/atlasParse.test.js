const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeDnsAnswer, parsePing, parseDns, parseResults } = require('./atlasParse');

// Builds a DNS response packet for ioda.live with the given rcode and A records.
function dnsPacket({ rcode = 0, answers = [] }) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8180 | rcode, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(answers.length, 6);
  const name = Buffer.from([4, ...Buffer.from('ioda'), 4, ...Buffer.from('live'), 0]);
  const question = Buffer.concat([name, Buffer.from([0, 1, 0, 1])]);
  const records = answers.map((ip) => Buffer.concat([
    Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4]), // compressed name, A, IN, ttl, len 4
    Buffer.from(ip.split('.').map(Number)),
  ]));
  return Buffer.concat([header, question, ...records]).toString('base64');
}

test('decodeDnsAnswer reads rcode and A records through name compression', () => {
  const decoded = decodeDnsAnswer(dnsPacket({ answers: ['198.49.23.144', '1.2.3.4'] }));
  assert.equal(decoded.rcode, 0);
  assert.deepEqual(decoded.answers, ['198.49.23.144', '1.2.3.4']);
});

test('decodeDnsAnswer reports a SERVFAIL and survives garbage', () => {
  assert.equal(decodeDnsAnswer(dnsPacket({ rcode: 2 })).rcode, 2);
  assert.equal(decodeDnsAnswer('AAAA'), null);
  assert.equal(decodeDnsAnswer(undefined), null);
});

test('parsePing: a reply has an RTT, a failure uses the -1 sentinel and gets none', () => {
  const ok = parsePing({ prb_id: 1, timestamp: 100, sent: 1, rcvd: 1, avg: 182.04 });
  assert.deepEqual([ok.ok, ok.rtt], [true, 182.04]);
  const failed = parsePing({ prb_id: 1, timestamp: 100, sent: 1, rcvd: 0, avg: -1, min: -1, max: -1 });
  assert.deepEqual([failed.ok, failed.rtt], [false, null]);
});

test('parseDns: any resolver answering makes the run good; timeouts and rcodes are counted', () => {
  const row = {
    prb_id: 7,
    timestamp: 200,
    resultset: [
      { dst_addr: '172.29.3.1', result: { rt: 258.6, abuf: dnsPacket({ answers: ['198.49.23.144'] }) } },
      { dst_addr: '5.200.200.200', error: { timeout: 5000 } },
      { dst_addr: '8.8.8.8', result: { rt: 30, abuf: dnsPacket({ rcode: 2 }) } },
    ],
  };
  const parsed = parseDns(row);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.rtt, 258.6);
  assert.deepEqual(parsed.answers, ['198.49.23.144']);
  assert.deepEqual(parsed.resolvers.map((r) => r.outcome), ['ok', 'timeout', 'rcode2']);
});

test('parseDns: all resolvers failing is a failed run', () => {
  const parsed = parseDns({ prb_id: 7, timestamp: 1, resultset: [{ dst_addr: 'x', error: { timeout: 5000 } }] });
  assert.equal(parsed.ok, false);
  assert.equal(parsed.rtt, null);
});

test('parseResults drops rows without a probe or timestamp', () => {
  const rows = [{ prb_id: 1, timestamp: 1, rcvd: 1, sent: 1, avg: 5 }, { timestamp: 1 }, null];
  assert.equal(parseResults('ping', rows).length, 1);
});
