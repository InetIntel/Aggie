'use strict';

const Group = require('../../models/group');
const Report = require('../../models/report');
const NotableActivity = require('../../models/notableActivity');
const ActivityDismissal = require('../../models/activityDismissal');
const eventRouter = require('../sockets/event-router');
const {
  getMaterializedNotableActivities,
} = require('../utils/analyticsMaterialization');
const {
  getBucketEndUtc,
  getBucketStartUtc,
  resolveAnalyticsTimeWindow,
} = require('../utils/analyticsTime');
const {
  attachReportsToGroup,
  removeReportsFromGroup,
} = require('../utils/reportGroupActions');
const { countReports } = require('../utils/reportCounts');
const { manualTimeFlagsForCreate } = require('../utils/incidentDuration');
const { filterNotableActivitiesForUser } = require('../utils/analyticsAccess');
const { buildOutageReportMatch } = require('../utils/analyticsAggregation');
const { combineReportFilters } = require('../utils/reportSourceAccess');

// All entity levels — matches the frontend's ENTITY_LEVEL_OPTIONS (src/api/common.ts).
// Alert metric counts carry these so their filter/dedup matches the deduped alerts list.
const ENTITY_LEVEL_OPTIONS = ['Region', 'AS - Region', 'AS - Country', 'AS'];

// Single source of truth for the six triage rows, expressed as the deep-link URL params
// a monitor lands on. `status`/`groupId`/`irrelevant` mirror the reports list filters.
const METRIC_ROWS = [
  { key: 'read', label: 'Read', params: { status: 'Read', irrelevant: 'all' } },
  { key: 'unread', label: 'Unread', params: { status: 'Unread', irrelevant: 'all' } },
  { key: 'linked', label: 'Linked to incident', params: { groupId: 'any', irrelevant: 'all' } },
  { key: 'unlinked', label: 'Unlinked to incident', params: { groupId: 'none', irrelevant: 'all' } },
  { key: 'investigate-linked', label: 'Investigate — linked', params: { groupId: 'any', irrelevant: 'false' } },
  { key: 'investigate-unlinked', label: 'Investigate — unlinked', params: { groupId: 'none', irrelevant: 'false' } },
];

const METRIC_CATEGORIES = [
  { key: 'alerts', label: 'Alerts', isOutageEvent: true },
  { key: 'social', label: 'Social Media', isOutageEvent: false },
];

// Project a materialized (global) result set down to what this request may see.
const applyAccessToActivities = async (req, data) => {
  const notableActivities = await filterNotableActivitiesForUser(
    data.notableActivities,
    {
      user: req.accessUser || req.user,
      accessFilter: req.reportSourceAccessFilter,
      incidentAccess: req.incidentAccess,
    }
  );

  return {
    ...data,
    notableActivities,
    highConfidenceActivities: notableActivities.filter(
      (activity) => activity.isHighConfidence
    ),
  };
};

exports.analytics_notable_activities = async (req, res) => {
  try {
    // Fetch unlimited, project for this user, then apply the caller's limit, so a
    // restricted user still receives a full page rather than a page with holes in it.
    const { limit, ...options } = parseAnalyticsQuery(req.query, { allowLimit: true });
    const data = await applyAccessToActivities(
      req,
      await getMaterializedNotableActivities(options)
    );

    data.notableActivities = await attachDismissals(data.notableActivities);
    data.highConfidenceActivities = data.notableActivities.filter(
      (activity) => activity.isHighConfidence
    );

    if (typeof limit === 'number' && limit >= 0) {
      data.notableActivities = data.notableActivities.slice(0, limit);
      data.highConfidenceActivities = data.highConfidenceActivities.slice(0, limit);
    }

    return res.status(200).send(data);
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error fetching notable activities');
  }
};

exports.analytics_overview = async (req, res) => {
  try {
    const data = await applyAccessToActivities(
      req,
      await getMaterializedNotableActivities(parseAnalyticsQuery(req.query))
    );
    return res.status(200).send({
      cacheKey: data.cacheKey,
      cacheStatus: data.cacheStatus,
      computedAt: data.computedAt,
      expiresAt: data.expiresAt,
      rangePreset: data.rangePreset,
      bucketPreset: data.bucketPreset,
      bucketSizeMinutes: data.bucketSizeMinutes,
      aggregationMethod: data.aggregationMethod,
      startTimeToleranceMinutes: data.startTimeToleranceMinutes,
      timeZone: data.timeZone,
      rangeStartUtc: data.rangeStartUtc,
      rangeEndUtc: data.rangeEndUtc,
      metrics: {
        notableActivityCount: data.notableActivities.length,
        highConfidenceActivityCount: data.highConfidenceActivities.length,
        totalReports: sumReports(data.notableActivities),
      },
      timeSeries: buildActivityTimeSeries(
        data,
        await countOoniZeroDomainsByBucket(data, req.reportSourceAccessFilter)
      ),
    });
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error fetching analytics overview');
  }
};

exports.analytics_report_metrics = async (req, res) => {
  try {
    const { range, from, to, timeZone } = parseAnalyticsQuery(req.query);
    const timeWindow = resolveAnalyticsTimeWindow({ range, from, to, timeZone });
    const after = timeWindow.rangeStartUtc.toISOString();
    const before = timeWindow.rangeEndUtc.toISOString();

    const categories = await Promise.all(
      METRIC_CATEGORIES.map(async (category) => {
        const metrics = await Promise.all(
          METRIC_ROWS.map(async (row) => {
            // Alerts are outage events: range-filter by outageStartedAt (outageAfter/
            // outageBefore). Social posts filter by authoredAt (after/before). Both the
            // deep-link and the count use the same bounds so parity holds.
            const rangeParams =
              category.key === 'alerts'
                ? { outageAfter: after, outageBefore: before }
                : { after, before };

            // Deep-link params the frontend serializes into the destination list URL.
            const query = { ...row.params, ...rangeParams };

            // Query the count runs. Alerts mirror the list's forced entityLevel + dedup
            // so the metric equals the deduped alerts list's "Showing X of N".
            const queryData = {
              ...row.params,
              ...rangeParams,
              isOutageEvent: category.isOutageEvent,
            };
            let hideDuplicateASNs;
            if (category.key === 'alerts') {
              queryData.entityLevel = ENTITY_LEVEL_OPTIONS;
              hideDuplicateASNs = 'true';
            }

            // The access filter is mandatory here: without it the metric counts
            // reports from sources the caller cannot see, and stops matching the
            // deep-linked list's "Showing X of N".
            const count = await countReports(queryData, {
              hideDuplicateASNs,
              accessFilter: req.reportSourceAccessFilter,
            });
            return { key: row.key, label: row.label, count, query };
          })
        );
        return { key: category.key, label: category.label, metrics };
      })
    );

    return res.status(200).send({
      rangePreset: timeWindow.rangePreset,
      rangeStartUtc: timeWindow.rangeStartUtc,
      rangeEndUtc: timeWindow.rangeEndUtc,
      categories,
    });
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error fetching report metrics');
  }
};

exports.analytics_create_incident = async (req, res) => {
  try {
    const notableActivity = await getNotableActivityFromBody(req.body);
    const groupPayload = req.body.group || req.body.incident;

    if (!groupPayload || typeof groupPayload !== 'object') {
      return res.status(400).send('group payload is required');
    }

    const {
      accessPolicy,
      incidentDurationSeconds,
      incidentStartedAtManual,
      incidentEndedAtManual,
      ...safeGroupPayload
    } = groupPayload;

    const group = await Group.create({
      ...safeGroupPayload,
      ...manualTimeFlagsForCreate(safeGroupPayload),
      creator: req.user,
    });

    await eventRouter.publish('groups:create', group);
    await attachReportsToGroup(notableActivity.reportIds, group._id, {
      markRead: true,
      addedBy: req.user && req.user._id,
    });
    await updateSnapshotIncident(notableActivity, group._id);

    return res.status(200).send(group);
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error creating incident from notable activity');
  }
};

exports.analytics_update_incident = async (req, res) => {
  try {
    const notableActivity = await getNotableActivityFromBody(req.body);
    const mode = req.body.mode;
    const groupId = req.body.groupId || notableActivity.incidentId;

    if (mode !== 'add' && mode !== 'remove') {
      return res.status(400).send('mode must be "add" or "remove"');
    }

    if (!groupId) {
      return res.status(400).send('groupId is required');
    }

    if (mode === 'add') {
      const updatedGroup = await attachReportsToGroup(notableActivity.reportIds, groupId, {
        markRead: true,
        addedBy: req.user && req.user._id,
      });
      await updateSnapshotIncident(notableActivity, groupId);
      return res.status(200).send(updatedGroup || { _id: groupId });
    }

    const updatedGroup = await removeReportsFromGroup(notableActivity.reportIds, groupId);
    await updateSnapshotIncident(notableActivity, null);
    return res.status(200).send(updatedGroup || { _id: groupId });
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error updating incident from notable activity');
  }
};

// Dismissals are shared: hiding an activity hides it for everyone. The route's access
// chain only lets through a caller who can see and edit every report in the activity, so
// nobody hides reports they never saw. A dismissal stays put as new reports arrive.
exports.analytics_dismiss_activity = async (req, res) => {
  try {
    const notableActivity = await getNotableActivityFromBody(req.body);
    const { eventAggKey } = notableActivity;

    try {
      await ActivityDismissal.updateOne(
        { eventAggKey },
        {
          $setOnInsert: {
            eventAggKey,
            dismissedBy: req.user && req.user._id,
            dismissedAt: new Date(),
          },
        },
        { upsert: true }
      ).exec();
    } catch (err) {
      // Two users dismissing at once race the upsert; the loser's insert hits the
      // unique index, and the activity is dismissed either way.
      if (err.code !== 11000) throw err;
    }

    const dismissal = await ActivityDismissal.findOne({ eventAggKey })
      .populate({ path: 'dismissedBy', select: 'username' })
      .lean()
      .exec();
    return res.status(200).send({ eventAggKey, dismissal: toDismissalResponse(dismissal) });
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error dismissing notable activity');
  }
};

exports.analytics_restore_activity = async (req, res) => {
  try {
    const { eventAggKey } = await getNotableActivityFromBody(req.body);
    await ActivityDismissal.deleteOne({ eventAggKey }).exec();
    return res.status(200).send({ eventAggKey, dismissal: null });
  } catch (err) {
    return handleAnalyticsError(res, err, 'Error restoring notable activity');
  }
};

// Look dismissals up by the keys already in this caller's results, so a response never
// reveals dismissals of activities the caller cannot see.
async function attachDismissals(activities) {
  if (!activities.length) return activities;

  const keys = [...new Set(activities.map((activity) => activity.eventAggKey))];
  const dismissals = await ActivityDismissal.find({ eventAggKey: { $in: keys } })
    .populate({ path: 'dismissedBy', select: 'username' })
    .lean()
    .exec();
  const byKey = new Map(dismissals.map((dismissal) => [dismissal.eventAggKey, dismissal]));

  return activities.map((activity) => ({
    ...activity,
    dismissal: toDismissalResponse(byKey.get(activity.eventAggKey)),
  }));
}

function toDismissalResponse(dismissal) {
  if (!dismissal) return null;
  return {
    dismissedAt: dismissal.dismissedAt,
    // Null when the dismissing user has since been deleted.
    dismissedBy: (dismissal.dismissedBy && dismissal.dismissedBy.username) || null,
  };
}

function parseAnalyticsQuery(query = {}, parseOptions = {}) {
  // `aggregation` picks how reports are grouped into an activity ('bucket' | 'startTime');
  // `tolerance` is the startTime gap in minutes. `from`/`to` bound a `range=custom`, and
  // `timeZone` is the zone the bucket grid is laid out in, defaulting to UTC.
  const analyticsOptions = {
    range: query.range,
    bucket: query.bucket,
    aggregationMethod: query.aggregation,
    startTimeToleranceMinutes: query.tolerance,
    from: query.from,
    to: query.to,
    timeZone: query.timeZone,
  };

  if (parseOptions.allowLimit && query.limit !== undefined) {
    const limit = Number(query.limit);
    if (!Number.isInteger(limit) || limit < 0) {
      throw Object.assign(new Error('limit must be a non-negative integer'), {
        status: 400,
      });
    }
    analyticsOptions.limit = limit;
  }

  return analyticsOptions;
}

async function getNotableActivityFromBody(body = {}) {
  if (!body.cacheKey || !body.eventAggKey) {
    throw Object.assign(new Error('cacheKey and eventAggKey are required'), {
      status: 400,
    });
  }

  const notableActivity = await NotableActivity.findOne({
    cacheKey: body.cacheKey,
    eventAggKey: body.eventAggKey,
  }).exec();

  if (!notableActivity) {
    throw Object.assign(new Error('Notable activity snapshot not found'), {
      status: 404,
    });
  }

  return notableActivity;
}

async function updateSnapshotIncident(notableActivity, incidentId) {
  notableActivity.incidentId = incidentId || null;
  await notableActivity.save();
}

// Watched domains with zero measurements at alert time, summed per bucket over OONI
// reports, for the trend chart's "OONI: Domains" option. Queried live rather than read
// from the notable-activity cache, whose reportBuckets carry only report counts. Uses the
// aggregation's own match so it covers the same OONI reports the chart counts.
async function countOoniZeroDomainsByBucket(data, accessFilter) {
  const match = {
    ...buildOutageReportMatch({
      rangeStartUtc: new Date(data.rangeStartUtc),
      rangeEndUtc: new Date(data.rangeEndUtc),
    }),
    _media: 'ooni',
  };
  const reports = await Report.find(combineReportFilters(match, accessFilter))
    .select('outageStartedAt metadata.rawAPIResponse.zeroDomains')
    .lean()
    .exec();

  const counts = new Map();
  for (const report of reports) {
    // Volume alerts (all-domains mode) have no per-domain list, so they add nothing.
    const zeroDomains = report.metadata?.rawAPIResponse?.zeroDomains;
    const count = Array.isArray(zeroDomains) ? zeroDomains.length : 0;
    if (!count) continue;
    const bucketKey = getBucketStartUtc(
      report.outageStartedAt,
      data.bucketSizeMinutes,
      data.timeZone
    ).toISOString();
    counts.set(bucketKey, (counts.get(bucketKey) || 0) + count);
  }
  return counts;
}

function buildActivityTimeSeries(data, ooniZeroDomainCounts = new Map()) {
  const notableActivities = data.notableActivities || [];
  const buckets = new Map();
  const { bucketSizeMinutes, timeZone } = data;
  let cursor = getBucketStartUtc(data.rangeStartUtc, bucketSizeMinutes, timeZone);
  const rangeEnd = new Date(data.rangeEndUtc);

  const getBucket = (bucketStart) => {
    const bucketKey = new Date(bucketStart).toISOString();
    if (!buckets.has(bucketKey)) {
      buckets.set(bucketKey, {
        bucketStart: new Date(bucketStart),
        bucketEnd: getBucketEndUtc(new Date(bucketStart), bucketSizeMinutes, timeZone),
        totalReports: 0,
        // { <media>: count } for the chart's per-source lines; sums to totalReports.
        reportsBySource: {},
        // Sum of zeroDomains across this bucket's OONI reports (see countOoniZeroDomainsByBucket).
        ooniZeroDomainCount: 0,
        notableActivityCount: 0,
        highConfidenceActivityCount: 0,
      });
    }
    return buckets.get(bucketKey);
  };

  // Seed every bucket in the range so the chart draws a continuous line through the
  // empty ones. Shares getBucket so seeded and on-demand buckets have the same shape.
  while (cursor < rangeEnd) {
    getBucket(cursor);
    cursor = getBucketEndUtc(cursor, bucketSizeMinutes, timeZone);
  }

  for (const activity of notableActivities) {
    const current = getBucket(activity.bucketStart);
    current.notableActivityCount += 1;
    if (activity.isHighConfidence) current.highConfidenceActivityCount += 1;

    // Reports are counted in the bucket of their own outageStartedAt, which the chart's
    // "View Reports" link filters on. That differs from the activity bucket only for
    // merged OONI reports. Snapshots cached before reportBuckets existed fall back.
    const reportBuckets = activity.reportBuckets && activity.reportBuckets.length
      ? activity.reportBuckets
      : [{ bucketStart: activity.bucketStart, totalReports: activity.totalReports }];
    for (const reportBucket of reportBuckets) {
      const current = getBucket(reportBucket.bucketStart);
      current.totalReports += reportBucket.totalReports || 0;
      for (const [source, count] of Object.entries(reportBucket.sourceCounts || {})) {
        current.reportsBySource[source] = (current.reportsBySource[source] || 0) + count;
      }
    }
  }

  for (const [bucketStart, count] of ooniZeroDomainCounts) {
    getBucket(bucketStart).ooniZeroDomainCount += count;
  }

  return [...buckets.values()].sort(
    (a, b) => new Date(a.bucketStart).getTime() - new Date(b.bucketStart).getTime()
  );
}

function sumReports(notableActivities) {
  return notableActivities.reduce(
    (total, activity) => total + (activity.totalReports || 0),
    0
  );
}

function handleAnalyticsError(res, err, fallbackMessage) {
  const status = err.status || (isValidationError(err) ? 400 : 500);
  if (status >= 500) {
    console.error(fallbackMessage, err);
  }
  return res.status(status).send(err.message || fallbackMessage);
}

function isValidationError(err) {
  return Boolean(
    err &&
    typeof err.message === 'string' &&
    err.message.startsWith('Unsupported analytics')
  );
}
