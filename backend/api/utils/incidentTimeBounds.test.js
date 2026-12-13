'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  applyIncidentTimeBounds,
  manualTimeFlagsForCreate,
} = require('./incidentTimeBounds');

const d = (iso) => new Date(iso);

const closedAlert = (start, end) => ({
  isOutageEvent: true,
  isOutageOngoing: false,
  outageStartedAt: d(start),
  outageEndedAt: d(end),
});

const reports = [
  closedAlert('2026-11-01T00:00:00Z', '2026-11-01T06:00:00Z'),
  closedAlert('2026-11-01T02:00:00Z', '2026-11-01T10:00:00Z'),
];

test('fills start, end, and duration from alerts when no time is manual', () => {
  const group = {};
  applyIncidentTimeBounds(group, reports);
  assert.equal(group.incidentStartedAt.toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(group.incidentEndedAt.toISOString(), '2026-11-01T10:00:00.000Z');
  assert.equal(group.incidentDurationSeconds, 10 * 3600);
});

test('keeps a manual end time and calculates the start', () => {
  const group = {
    incidentEndedAtManual: true,
    incidentEndedAt: d('2026-11-02T00:00:00Z'),
  };
  applyIncidentTimeBounds(group, reports);
  assert.equal(group.incidentStartedAt.toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(group.incidentEndedAt.toISOString(), '2026-11-02T00:00:00.000Z');
  assert.equal(group.incidentDurationSeconds, 24 * 3600);
});

test('keeps a manual null end time when the alerts have an end', () => {
  const group = { incidentEndedAtManual: true, incidentEndedAt: null };
  applyIncidentTimeBounds(group, reports);
  assert.equal(group.incidentEndedAt, null);
  assert.equal(group.incidentDurationSeconds, null);
});

test('keeps manual times when the incident has no reports', () => {
  const group = {
    incidentStartedAtManual: true,
    incidentStartedAt: d('2026-11-01T00:00:00Z'),
    incidentEndedAt: d('2026-11-01T05:00:00Z'),
  };
  applyIncidentTimeBounds(group, []);
  assert.equal(group.incidentStartedAt.toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(group.incidentEndedAt, null);
});

test('sets the calculated end to null when a manual start is after it', () => {
  const group = {
    incidentStartedAtManual: true,
    incidentStartedAt: d('2026-11-03T00:00:00Z'),
  };
  applyIncidentTimeBounds(group, reports);
  assert.equal(group.incidentStartedAt.toISOString(), '2026-11-03T00:00:00.000Z');
  assert.equal(group.incidentEndedAt, null);
  assert.equal(group.incidentDurationSeconds, null);
});

test('sets the calculated start to null when a manual end is before it', () => {
  const group = {
    incidentEndedAtManual: true,
    incidentEndedAt: d('2026-10-01T00:00:00Z'),
  };
  applyIncidentTimeBounds(group, reports);
  assert.equal(group.incidentStartedAt, null);
  assert.equal(group.incidentEndedAt.toISOString(), '2026-10-01T00:00:00.000Z');
});

test('an ongoing alert gives a null end unless the end is manual', () => {
  const ongoing = [...reports, { isOutageEvent: true, isOutageOngoing: true, outageStartedAt: d('2026-11-01T03:00:00Z') }];
  const auto = {};
  applyIncidentTimeBounds(auto, ongoing);
  assert.equal(auto.incidentEndedAt, null);

  const manual = { incidentEndedAtManual: true, incidentEndedAt: d('2026-11-01T12:00:00Z') };
  applyIncidentTimeBounds(manual, ongoing);
  assert.equal(manual.incidentEndedAt.toISOString(), '2026-11-01T12:00:00.000Z');
});

test('manualTimeFlagsForCreate marks only the times given at creation', () => {
  assert.deepEqual(manualTimeFlagsForCreate({ incidentStartedAt: '2026-11-01T00:00:00.000Z', incidentEndedAt: '' }), {
    incidentStartedAtManual: true,
    incidentEndedAtManual: false,
  });
  assert.deepEqual(manualTimeFlagsForCreate({}), {
    incidentStartedAtManual: false,
    incidentEndedAtManual: false,
  });
});
