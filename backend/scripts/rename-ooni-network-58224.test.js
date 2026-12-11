'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { renameNetwork, FILTER, UPDATE } = require('./rename-ooni-network-58224');

const quiet = { log() {} };

function fakeReports(count) {
  const calls = [];
  return {
    calls,
    countDocuments: async (filter) => { calls.push(['count', filter]); return count; },
    updateMany: async (filter, update) => { calls.push(['update', filter, update]); return { modifiedCount: count }; },
  };
}

test('preview counts the alerts and changes nothing', async () => {
  const reports = fakeReports(296);
  assert.equal(await renameNetwork(reports, false, quiet), 296);
  assert.deepEqual(reports.calls.map((call) => call[0]), ['count']);
});

test('apply renames only AS58224 alerts that still say MCCI', async () => {
  const reports = fakeReports(296);
  assert.equal(await renameNetwork(reports, true, quiet), 296);
  const [, filter, update] = reports.calls[1];
  assert.equal(filter, FILTER);
  assert.equal(update, UPDATE);
  assert.equal(filter._media, 'ooni');
  assert.ok(filter.guid.test('ooni:58224:domains:2026-11-30'));
  assert.ok(!filter.guid.test('ooni:44244:domains:2026-11-30'));
  assert.equal(filter['metadata.rawAPIResponse.networkName'], 'MCCI');
  assert.equal(update[0].$set['metadata.rawAPIResponse.networkName'], 'TCI');
  assert.deepEqual(update[0].$set.content.$replaceAll, {
    input: '$content', find: 'MCCI (AS58224)', replacement: 'TCI (AS58224)',
  });
});
