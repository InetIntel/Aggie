// Handles CRUD requests for sources.
'use strict';

var Source = require('../../models/source');
var Report = require('../../models/report');
var _ = require('lodash');

const { canManageSource, canViewSource } = require('../../access/sourceAccess');
const { normalizeCountryCodes } = require('../../access/countryCodes');
const { getSourceAccessUser } = require('../utils/sourceAccessUser');
const SUPPORTED_OONI_TESTS = require('../../config/models/ooniTests');
const { cleanDomainList } = require('../../fetching/ooniAlerts');
const atlasApi = require('../../fetching/atlasApi');
const { MEASUREMENT_TYPES, targetOf } = require('../../fetching/atlasParse');
const { validateThresholds } = require('../../fetching/atlasAlerts');
const AtlasSeries = require('../../models/atlasSeries');

// How far back the "observed ASNs" summary looks for asn-scoped reports.
const OBSERVED_ASN_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

// Light, defensive normalization of the structured per-media config so a bad
// value can't reach the schema cast (500) or the fetching channel. Mutates the
// request body in place; returns an error message string, or null when valid.
var normalizeStructuredConfig = function (body) {
  if (!body) return null;

  if (body.asns !== undefined) {
    if (!Array.isArray(body.asns)) return 'asns must be an array of ASN numbers.';
    const cleaned = body.asns
      .map((asn) => Number(asn))
      .filter((asn) => Number.isInteger(asn) && asn > 0);
    body.asns = cleaned;
  }

  if (body.ooniTestName) {
    if (!SUPPORTED_OONI_TESTS.includes(body.ooniTestName)) {
      return 'Unsupported OONI test.';
    }
  }

  if (body.ooniDomains !== undefined) {
    if (!Array.isArray(body.ooniDomains)) return 'ooniDomains must be an array of domains.';
    // Same cleaning the OONI channel applies (case, trailing dot, unicode), but a bad entry
    // is refused by name here instead of failing later when the source starts.
    const { domains, invalid } = cleanDomainList(body.ooniDomains);
    if (invalid.length > 0) return `Invalid OONI domain(s): ${invalid.join(', ')}.`;
    body.ooniDomains = domains;
  }

  if (body.atlasMeasurements !== undefined) {
    const error = normalizeAtlasMeasurements(body);
    if (error) return error;
  }

  if (body.atlasThresholds !== undefined) {
    const error = validateThresholds(body.atlasThresholds);
    if (error) return error;
  }

  return null;
};

var ATLAS_MAX_MEASUREMENTS = 60;

// The measurement list of a RIPE Atlas feed. Rows without an ID are kept (the form saves
// work in progress) and skipped by the channel; duplicates are rejected.
var normalizeAtlasMeasurements = function (body) {
  if (!Array.isArray(body.atlasMeasurements)) return 'atlasMeasurements must be an array.';
  if (body.atlasMeasurements.length > ATLAS_MAX_MEASUREMENTS) {
    return 'A feed can have at most ' + ATLAS_MAX_MEASUREMENTS + ' measurements.';
  }

  const seen = new Set();
  const rows = [];
  for (const raw of body.atlasMeasurements) {
    const row = raw || {};
    const measurementId = row.measurementId === '' || row.measurementId == null ? null : Number(row.measurementId);
    if (measurementId !== null && (!Number.isInteger(measurementId) || measurementId <= 0)) {
      return 'Measurement IDs must be positive whole numbers.';
    }
    const probeIds = Array.isArray(row.probeIds)
      ? [...new Set(row.probeIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))].sort((a, b) => a - b)
      : [];
    const measurementType = MEASUREMENT_TYPES.includes(row.measurementType) ? row.measurementType : 'ping';
    if (measurementType !== 'ping' && probeIds.length) {
      return 'Only ping measurements can follow single probes; leave the probe IDs empty.';
    }
    if (measurementId !== null) {
      const key = measurementId + ':' + probeIds.join(',');
      if (seen.has(key)) return 'Measurement ' + measurementId + ' is listed twice.';
      seen.add(key);
    }
    rows.push({
      label: String(row.label || '').trim().slice(0, 80),
      measurementId: measurementId === null ? undefined : measurementId,
      measurementType: measurementType,
      probeIds: probeIds,
      af: row.af === 4 || row.af === 6 ? row.af : undefined,
      target: row.target ? String(row.target).trim().slice(0, 255) : undefined,
      family: row.family ? String(row.family).trim().slice(0, 40) : undefined,
    });
  }
  body.atlasMeasurements = rows;
  return null;
};

var sourcePopulate = [
  { path: 'user', select: 'username' },
  { path: 'credentials' },
  { path: 'accessPolicy.teams', select: 'name description active' },
];

// Create a new Source
exports.source_create = (req, res) => {
  if (!canManageSource(req.accessUser || req.user)) {
    return res.status(403).send('Unauthorized to create sources.');
  }

  // set user as the logged in user
  if (req.user) req.body.user = req.user._id;

  const configError = normalizeStructuredConfig(req.body);
  if (configError) return res.status(400).send(configError);

  try {
    normalizeSourceCountries(req.body);
    normalizeAccessPolicy(req.body);
    validateCountryAccessPolicy(req.body);
  } catch (err) {
    return res.status(err.status || 400).send(err.message);
  }

  Source.create(req.body, function (err, source) {
    if (err) {
      return res.status(err.status).send(err.message);
    }

    res.status(200).send(source);
  });
}

// Get a list of all sources
exports.source_sources = async (req, res) => {
  try {
    const sources = await Source.find({}, '-events')
      .sort('nickname')
      .populate(sourcePopulate)
      .exec();

    const counts = await Source.aggregate([
      {
        $project: {
          distinctErrorCount: {
            $size: { $slice: [{ $ifNull: ['$events', []] }, -50] },
          },
        },
      },
    ]);
    const countById = {};
    counts.forEach((count) => {
      countById[count._id.toString()] = count.distinctErrorCount;
    });

    const accessUser = await getSourceAccessUser(req);
    const visibleSources = sources
      .filter((source) => canViewSource(accessUser, source))
      .map((source) => {
        const obj = source.toObject();
        obj.distinctErrorCount = countById[source._id.toString()] || 0;
        return obj;
      });

    if (res.headersSent) return;

    return res.status(200).send(visibleSources);
  } catch (err) {
    if (res.headersSent) return;

    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to fetch sources.');
  }
}

exports.source_details = (req, res) => {
  Source.findByIdWithLatestEvents(req.params._id, function (err, source) {
    if (err) return res.status(err.status || 500).send(err.message);
    if (!source) return res.sendStatus(404);

    Source.populate(
      source,
      sourcePopulate,
      async function (err, source) {
        if (err) return res.status(err.status || 500).send(err.message);

        try {
          const accessUser = await getSourceAccessUser(req);

          if (res.headersSent) return;

          if (!canViewSource(accessUser, source)) {
            return res.status(403).send('Unauthorized to view this source.');
          }

          const obj = source.toObject();
          obj.distinctErrorCount = Source.distinctErrorCount(source.events);
          return res.status(200).send(obj);
        } catch (err) {
          if (res.headersSent) return;

          return res
            .status(err.status || 500)
            .send(err.message || 'Unable to check source access.');
        }
      }
    );
  });
}

// GET /api/source/:_id/observed-asns
// Summarize which ASNs a source has actually produced (asn-scoped) reports for
// recently. Read-only visibility — used by the Cloudflare feed details view,
// where collection is country-wide and the ASNs seen aren't a configured input.
exports.source_observed_asns = async (req, res) => {
  try {
    const source = await Source.findById(req.params._id);
    if (!source) return res.sendStatus(404);

    const accessUser = await getSourceAccessUser(req);
    if (res.headersSent) return;

    if (!canViewSource(accessUser, source)) {
      return res.status(403).send('Unauthorized to view this source.');
    }

    const since = new Date(Date.now() - OBSERVED_ASN_WINDOW_MS);

    const rows = await Report.aggregate([
      {
        $match: {
          _sources: String(source._id),
          isAsnScoped: true,
          asn: { $ne: null },
          fetchedAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: '$asn',
          count: { $sum: 1 },
          lastSeen: { $max: '$fetchedAt' },
          geoScope: { $last: '$geoScope' },
        },
      },
      { $sort: { count: -1 } },
    ]);

    const observed = rows.map((row) => ({
      asn: row._id,
      count: row.count,
      lastSeen: row.lastSeen,
      geoScope: row.geoScope,
    }));

    return res.status(200).send(observed);
  } catch (err) {
    if (res.headersSent) return;
    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to fetch observed ASNs.');
  }
};

//helper for source.lpopulate
var normalizeAccessPolicy = function (sourceData) {
  if (!sourceData.accessPolicy) return;

  var accessPolicy = sourceData.accessPolicy;

  if (!accessPolicy.mode) {
    accessPolicy.mode = 'public';
  }

  if (!Array.isArray(accessPolicy.teams)) {
    accessPolicy.teams = [];
  }

  if (accessPolicy.cutoffDate === '') {
    accessPolicy.cutoffDate = null;
  }

  if (accessPolicy.mode === 'public') {
    accessPolicy.teams = [];
    accessPolicy.cutoffDate = null;
  }

  if (accessPolicy.mode === 'restricted') {
    accessPolicy.cutoffDate = null;
  }

  if (accessPolicy.mode === 'country_restricted') {
    accessPolicy.teams = [];
    accessPolicy.cutoffDate = null;
  }
};

var normalizeSourceCountries = function (sourceData) {
  if (sourceData.countryCodes === undefined) return;
  sourceData.countryCodes = normalizeCountryCodes(sourceData.countryCodes);
};

var validateCountryAccessPolicy = function (sourceData, currentSource) {
  const accessPolicy = sourceData.accessPolicy || (currentSource && currentSource.accessPolicy);
  if (!accessPolicy || accessPolicy.mode !== 'country_restricted') return;

  const countryCodes = sourceData.countryCodes !== undefined
    ? sourceData.countryCodes
    : currentSource && currentSource.countryCodes;

  if (!Array.isArray(countryCodes) || countryCodes.length === 0) {
    const err = new Error('Choose at least one country for country-restricted access.');
    err.status = 400;
    throw err;
  }
};


exports.source_update = async (req, res, next) => {
  if (req.params._id === '_events') return next();

  try {
    const source = await Source.findById(req.params._id);

    if (!source) {
      return res.sendStatus(404);
    }

    const accessUser = await getSourceAccessUser(req);

    if (res.headersSent) return;

    if (!canManageSource(accessUser, source)) {
      return res.status(403).send('Unauthorized to update this source.');
    }

    const configError = normalizeStructuredConfig(req.body);
    if (configError) return res.status(400).send(configError);

    normalizeSourceCountries(req.body);
    normalizeAccessPolicy(req.body);
    validateCountryAccessPolicy(req.body, source);

    // Update the actual values
    _.forEach(_.omit(req.body, ['_id', 'user', 'events']), function (val, key) {
      source[key] = val;
    });

    await source.save();

    return res.sendStatus(200);
  } catch (err) {
    if (res.headersSent) return;

    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to update source.');
  }
}

exports.source_reset_errors = async (req, res) => {
  try {
    const source = await Source.findById(req.params._id);

    if (!source) {
      return res.sendStatus(404);
    }

    const accessUser = await getSourceAccessUser(req);

    if (res.headersSent) return;

    if (!canManageSource(accessUser, source)) {
      return res.status(403).send('Unauthorized to reset this source.');
    }

    Source.resetUnreadErrorCount(req.params._id, function (err, source) {
      if (res.headersSent) return;
      if (err) return res.status(err.status || 500).send(err.message);
      if (!source) return res.sendStatus(404);

      return res.status(200).send(source);
    });
  } catch (err) {
    if (res.headersSent) return;

    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to reset source errors.');
  }
}
// Delete a Source
exports.source_delete = async (req, res, next) => {
  if (req.params._id === '_all') return next();

  try {
    const source = await Source.findById(req.params._id);

    if (!source) {
      return res.sendStatus(404);
    }

    const accessUser = await getSourceAccessUser(req);

    if (res.headersSent) return;

    if (!canManageSource(accessUser, source)) {
      return res.status(403).send('Unauthorized to delete this source.');
    }

    source.remove((err) => {
      if (res.headersSent) return;
      if (err) return res.status(err.status || 500).send(err.message);

      return res.sendStatus(200);
    });
  } catch (err) {
    if (res.headersSent) return;

    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to delete source.');
  }
}

// Delete all Sources
exports.source_delete_all = (req, res) => {
  if (!canManageSource(req.accessUser || req.user)) {
    return res.status(403).send('Unauthorized to delete sources.');
  }

  Source.find(function (err, sources) {
    if (err) return res.status(err.status).send(err.message);
    if (sources.length === 0) return res.sendStatus(200);
    var remaining = sources.length;
    sources.forEach(function (source) {
      // Delete each source explicitly to catch it in model
      source.remove((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message)
          return;
        }
        
        if (--remaining === 0) return res.sendStatus(200);
      });
    });
  });
}

// update sources TODO: This doesn't work I'm just putting a placeholder here.
exports.source_update_all = (req, res) => {
  if (!canManageSource(req.accessUser || req.user)) {
    return res.status(403).send('Unauthorized to update sources.');
  }

  Source.find(function (err, sources) {
    if (err) return res.status(err.status).send(err.message);
    if (sources.length === 0) return res.sendStatus(200);
    var remaining = sources.length;
    sources.forEach(function (source) {
      // Delete each source explicitly to catch it in model
      source.remove((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message)
          return;
        }
        if (--remaining === 0) return res.sendStatus(200);
      });
    });
  });
}


// ---- RIPE Atlas helpers for the feed form and the feed details page ----

// Looks a measurement up on Atlas so the form can check a row before it is saved.
exports.atlas_measurement_lookup = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).send('Invalid measurement ID.');
  try {
    const meta = await atlasApi.fetchMeasurementMeta(id);
    res.status(200).send({
      id: meta.id,
      type: meta.type,
      supported: MEASUREMENT_TYPES.includes(meta.type),
      af: meta.af || null,
      target: targetOf(meta) || null,
      description: meta.description || null,
      interval: meta.interval || null,
      status: meta.status ? meta.status.name : null,
      isPublic: meta.is_public !== false,
      isOneOff: !!meta.is_oneoff,
      probesScheduled: meta.probes_scheduled || meta.participant_count || null,
      // Built-ins have no fixed probe list, so they can only be followed through probe IDs.
      needsProbeIds: !(meta.probes_scheduled || meta.participant_count)
        || (meta.probes_scheduled || meta.participant_count) > atlasApi.MAX_PROBES_PER_RUN,
    });
  } catch (err) {
    if (err.status === 404) return res.status(404).send('Measurement not found on RIPE Atlas.');
    res.status(502).send('Could not reach RIPE Atlas: ' + err.message);
  }
};

// Checks a probe ID (an anchor, for example) before it is saved in a feed.
exports.atlas_probe_lookup = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).send('Invalid probe ID.');
  try {
    const probe = await atlasApi.fetchProbe(id);
    res.status(200).send({
      id: probe.id,
      asn: probe.asn,
      status: probe.status,
      isAnchor: probe.isAnchor,
      countryCode: probe.countryCode,
      description: probe.description,
    });
  } catch (err) {
    if (err.status === 404) return res.status(404).send('Probe not found on RIPE Atlas.');
    res.status(502).send('Could not reach RIPE Atlas: ' + err.message);
  }
};

var loadViewableSource = async function (req, res) {
  const source = await Source.findById(req.params._id);
  if (!source) { res.sendStatus(404); return null; }
  const accessUser = await getSourceAccessUser(req);
  if (res.headersSent) return null;
  if (!canViewSource(accessUser, source)) {
    res.status(403).send('Unauthorized to view this source.');
    return null;
  }
  return source;
};

// Recent runs of the feed's all-probe measurements (read-only, from saved summaries).
exports.source_atlas_runs = async (req, res) => {
  try {
    const source = await loadViewableSource(req, res);
    if (!source) return;
    const limit = Math.min(Number(req.query.limit) || 24, 100);
    const query = {
      'metadata.rawAPIResponse.kind': 'run_summary',
      'metadata.rawAPIResponse.sourceId': String(source._id),
    };
    if (req.query.measurementId) query['metadata.rawAPIResponse.measurementId'] = Number(req.query.measurementId);

    const docs = await Report.find(query, 'authoredAt metadata.rawAPIResponse')
      .sort({ authoredAt: -1 }).limit(limit).lean().exec();
    res.status(200).send(docs.map(function (doc) {
      const raw = doc.metadata.rawAPIResponse;
      return {
        measurementId: raw.measurementId,
        measurementType: raw.measurementType,
        label: raw.label,
        target: raw.target,
        bucketStart: raw.bucketStart,
        probesReported: raw.summary.probesReported,
        okCount: raw.summary.okCount,
        invalidCount: raw.summary.invalidCount,
        successRate: raw.summary.successRate,
        medianRtt: raw.summary.medianRtt,
      };
    }));
  } catch (err) {
    res.status(500).send(err.message);
  }
};

// Hourly series and probe status for the anchor rows of a feed.
exports.source_atlas_series = async (req, res) => {
  try {
    const source = await loadViewableSource(req, res);
    if (!source) return;
    const days = Math.min(Number(req.query.days) || 7, 60);
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);

    const rows = (source.atlasMeasurements || []).filter(function (row) {
      return row.measurementId && row.probeIds && row.probeIds.length;
    });
    const series = [];
    const probeIds = new Set();
    for (const row of rows) {
      for (const probeId of row.probeIds) {
        probeIds.add(probeId);
        const hours = await AtlasSeries.loadHours(source._id, 'm' + row.measurementId, probeId, from, to);
        series.push({
          key: 'm' + row.measurementId,
          label: row.label || 'Measurement ' + row.measurementId,
          probeId: probeId,
          hours: hours.map(function (h) {
            return { hour: h.hour, n: h.n, ok: h.ok, failed: h.failed, rttMedian: h.rttMedian, rttP95: h.rttP95 };
          }),
        });
      }
    }

    const probes = [];
    for (const probeId of probeIds) {
      try {
        probes.push(await atlasApi.fetchProbe(probeId));
      } catch (err) {
        probes.push({ id: probeId, status: null });
      }
    }
    res.status(200).send({ from: from, to: to, series: series, probes: probes });
  } catch (err) {
    res.status(500).send(err.message);
  }
};
