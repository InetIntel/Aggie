'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// Load a module with stub requires, so no Mongoose model opens a connection.
function loadModule(file, stubs) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), {
    module, exports: module.exports, require: (name) => stubs[name] || {},
  });
  return module.exports;
}

// Load reportCounts with a stub Report model. Each count returns the next value.
function load(counts) {
  const filters = [];
  const Report = {
    countDocuments: (filter) => {
      filters.push(filter);
      const value = counts[filters.length - 1];
      return { exec: () => Promise.resolve(value) };
    },
  };
  const { countIncidentReports } = loadModule('reportCounts.js', {
    '../../models/report': Report,
    './reportSourceAccess': loadModule('reportSourceAccess.js', {}),
  });
  return { countIncidentReports, filters };
}

test('without an access filter, all incident reports are visible', async () => {
  for (const accessFilter of [undefined, {}]) {
    const { countIncidentReports, filters } = load([4]);
    const counts = await countIncidentReports('incident', accessFilter);
    assert.deepEqual({ ...counts }, { total: 4, visible: 4, restricted: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(filters)), [{ _group: 'incident' }]);
  }
});

test('with an access filter, restricted is total minus visible', async () => {
  const accessFilter = { _sources: { $in: ['allowed'] } };
  const { countIncidentReports, filters } = load([5, 2]);
  const counts = await countIncidentReports('incident', accessFilter);
  assert.deepEqual({ ...counts }, { total: 5, visible: 2, restricted: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(filters)), [
    { _group: 'incident' },
    { $and: [{ _group: 'incident' }, accessFilter] },
  ]);
});

test('restricted is never negative when the two counts race', async () => {
  const { countIncidentReports } = load([2, 3]);
  const counts = await countIncidentReports('incident', { _sources: 'x' });
  assert.equal(counts.restricted, 0);
});
