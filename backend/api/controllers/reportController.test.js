'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const COUNTS = { total: 3, visible: 1, restricted: 2 };
const ACCESS_FILTER = { _sources: { $in: ['allowed'] } };

// Load the controller with stub requires, so no Mongoose model opens a connection.
function controller(countCalls) {
  const stubs = {
    lodash: require('lodash'),
    '../utils/reportCounts': {
      resolveUseDedup: () => false,
      countIncidentReports: (...args) => { countCalls.push(args); return Promise.resolve(COUNTS); },
    },
    '../../models/query/report-query': class {},
    '../../models/report': {
      queryReports: (_query, _page, callback) => callback(null, { total: 1, results: [] }),
    },
    '../utils/reportSourceAccess': {
      getReportSourceAccessFilter: async () => ACCESS_FILTER,
      getReportAccessUser: async () => ({ role: 'viewer' }),
    },
    '../middlewares/scopedPermissionMiddlewares': { resolvePermissionScope: async () => ({ global: true }) },
    '../../access/reportIncidentReferences': { hideRestrictedIncidentReferences: async (_user, payload) => payload },
  };
  const exports = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'reportController.js'), 'utf8'), {
    exports, console, require: (name) => stubs[name] || {},
  });
  return exports;
}

const request = (handlers, req) => new Promise((resolve) => {
  const res = {
    headersSent: false,
    status: () => res,
    send: (body) => { res.headersSent = true; resolve(body); },
  };
  handlers.report_reports(req, res);
});

test('incident report counts are attached when incident access was checked', async () => {
  const countCalls = [];
  const body = await request(controller(countCalls), {
    query: { groupId: 'incident' }, incident: { _id: 'incident' },
  });
  assert.deepEqual(countCalls, [['incident', ACCESS_FILTER]]);
  assert.deepEqual({ ...body.incidentReportCounts }, COUNTS);
});

test('incident report counts are omitted without a checked incident', async () => {
  const countCalls = [];
  const body = await request(controller(countCalls), { query: { groupId: 'incident' } });
  assert.equal(countCalls.length, 0);
  assert.equal('incidentReportCounts' in body, false);
  assert.equal(body.total, 1);
});
