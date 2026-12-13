'use strict';

const Group = require('../../models/group');
const Report = require('../../models/report');
const {
  computeIncidentTimeBoundsFromReports,
  applyIncidentTimeBounds,
  manualTimeFlagsForCreate,
  durationSecondsBetween,
} = require('./incidentTimeBounds');

async function loadIncidentTimeReports(reportIds) {
  if (!Array.isArray(reportIds) || reportIds.length === 0) return [];
  return Report.find({ _id: { $in: reportIds } })
    .select('isOutageEvent isOutageOngoing outageStartedAt outageEndedAt authoredAt')
    .lean()
    .exec();
}

/**
 * Recompute incidentStartedAt, incidentEndedAt, and incidentDurationSeconds
 * for a single group, based on its member reports. Manual times are kept.
 */
async function recomputeIncidentDurationForGroup(groupId) {
  if (!groupId) return;

  const group = await Group.findById(groupId);
  if (!group) return;

  const reports = await loadIncidentTimeReports(group._reports);
  applyIncidentTimeBounds(group, reports);

  await group.save();
}

/**
 * Batch recompute fields for multiple groups 
 */
async function recomputeIncidentDurationForGroups(groupIds) {
  if (!groupIds || !groupIds.length) return;
  const uniqueIds = [...new Set(groupIds.map((id) => id.toString()))];

  for (const gid of uniqueIds) {
    try {
      await recomputeIncidentDurationForGroup(gid);
    } catch (err) {
      console.warn('[incidentDuration] Failed to recompute duration for group', gid, err);
    }
  }
}

module.exports = {
  computeIncidentTimeBoundsFromReports,
  applyIncidentTimeBounds,
  loadIncidentTimeReports,
  manualTimeFlagsForCreate,
  durationSecondsBetween,
  recomputeIncidentDurationForGroup,
  recomputeIncidentDurationForGroups,
};