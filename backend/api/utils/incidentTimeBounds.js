'use strict';

// Pure functions for incident start/end times. No model or database imports,
// so unit tests can load this file without a database connection.

/**
 * Given a set of reports, compute:
 *   - earliest outageStartedAt/authoredAt (minStart)
 *   - latest outageEndedAt (maxEnd), or null if any member outage is still running
 *   - duration in seconds (or null if we don't have a closed interval)
 */
function computeIncidentTimeBoundsFromReports(reports) {
  let minStart = null;
  let maxEnd = null;
  let isOngoing = false;

  for (const r of reports) {

    if (!r.isOutageEvent) {continue};

    if (r.isOutageOngoing) {
      isOngoing = true;
    }

    const start = r.outageStartedAt || r.authoredAt || null;
    if (start instanceof Date && !Number.isNaN(start.getTime())) {
      if (!minStart || start < minStart) {
        minStart = start;
      }
    }

    const end = r.outageEndedAt;
    if (end instanceof Date && !Number.isNaN(end.getTime())) {
      if (!maxEnd || end > maxEnd) {
        maxEnd = end;
      }
    }
  }

  // The incident has not ended while any of its outages is still running, even if
  // its other reports have closed ends.
  if (isOngoing) {
    return { minStart, maxEnd: null, durationSeconds: null, isOngoing };
  }

  let durationSeconds = null;
  if (minStart && maxEnd) {
    durationSeconds = Math.floor((maxEnd.getTime() - minStart.getTime()) / 1000);
    if (durationSeconds < 0) {
      durationSeconds = null;
    }
  }

  return { minStart, maxEnd, durationSeconds, isOngoing };
}

function toValidDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function durationSecondsBetween(start, end) {
  const s = toValidDate(start);
  const e = toValidDate(end);
  if (!s || !e) return null;
  const seconds = Math.floor((e.getTime() - s.getTime()) / 1000);
  return seconds < 0 ? null : seconds;
}

/**
 * Set incidentStartedAt, incidentEndedAt, and incidentDurationSeconds on a
 * group document from its member reports. A time with its manual flag set
 * (incidentStartedAtManual / incidentEndedAtManual) is kept as the user set it.
 * The duration always comes from the final start and end times.
 * Does not save the group.
 */
function applyIncidentTimeBounds(group, reports) {
  const { minStart, maxEnd } = computeIncidentTimeBoundsFromReports(reports || []);

  if (!group.incidentStartedAtManual) group.incidentStartedAt = minStart || null;
  if (!group.incidentEndedAtManual) group.incidentEndedAt = maxEnd || null;

  // A manual time can conflict with a calculated time (for example, a manual
  // start after the calculated end). The group model rejects start > end, so
  // set the calculated time to null (unknown) to keep the manual time.
  const start = toValidDate(group.incidentStartedAt);
  const end = toValidDate(group.incidentEndedAt);
  if (start && end && start > end) {
    if (group.incidentStartedAtManual && !group.incidentEndedAtManual) {
      group.incidentEndedAt = null;
    } else if (group.incidentEndedAtManual && !group.incidentStartedAtManual) {
      group.incidentStartedAt = null;
    }
  }

  group.incidentDurationSeconds = durationSecondsBetween(
    group.incidentStartedAt,
    group.incidentEndedAt
  );
}

/**
 * Manual flags for a new incident: a time given at creation is a manual time.
 */
function manualTimeFlagsForCreate(payload) {
  return {
    incidentStartedAtManual: !!toValidDate(payload && payload.incidentStartedAt),
    incidentEndedAtManual: !!toValidDate(payload && payload.incidentEndedAt),
  };
}

module.exports = {
  computeIncidentTimeBoundsFromReports,
  applyIncidentTimeBounds,
  manualTimeFlagsForCreate,
  durationSecondsBetween,
};
