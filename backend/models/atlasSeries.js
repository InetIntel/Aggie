// Hourly roll-ups of Atlas ping results for one probe and one measurement. Raw results
// come in every few minutes per target, too many for reports, so only the hourly summary
// is kept. Rows expire after 120 days.

var database = require('../database');
var mongoose = database.mongoose;

var RETENTION_SECONDS = 120 * 24 * 60 * 60;

var schema = new mongoose.Schema({
  sourceId: { type: String, required: true },
  seriesKey: { type: String, required: true },   // e.g. "m1001" (measurement id)
  probeId: { type: Number, required: true },
  asn: { type: Number },
  hour: { type: Date, required: true, index: { expires: RETENTION_SECONDS } },
  n: { type: Number, default: 0 },
  ok: { type: Number, default: 0 },
  failed: { type: Number, default: 0 },
  rttMedian: { type: Number, default: null },
  rttP95: { type: Number, default: null },
  rttMax: { type: Number, default: null },
  rttMin: { type: Number, default: null },
});

// One row per source, series, probe and hour, so re-polls and backfills overwrite.
schema.index({ sourceId: 1, seriesKey: 1, probeId: 1, hour: 1 }, { unique: true });

var AtlasSeries = mongoose.model('AtlasSeries', schema);

// Upserts the buckets from foldHourly.
AtlasSeries.saveHours = function (sourceId, seriesKey, probeId, asn, hours) {
  if (!hours.length) return Promise.resolve();
  var ops = hours.map(function (h) {
    return {
      updateOne: {
        filter: { sourceId: String(sourceId), seriesKey: seriesKey, probeId: probeId, hour: h.hour },
        update: {
          $set: {
            asn: asn || null,
            n: h.n, ok: h.ok, failed: h.failed,
            rttMedian: h.rttMedian, rttP95: h.rttP95, rttMax: h.rttMax, rttMin: h.rttMin,
          },
        },
        upsert: true,
      },
    };
  });
  return AtlasSeries.bulkWrite(ops);
};

// How many hours a series has since `from`, and the latest one.
AtlasSeries.coverage = async function (sourceId, seriesKey, probeId, from) {
  var rows = await AtlasSeries.aggregate([
    { $match: { sourceId: String(sourceId), seriesKey: seriesKey, probeId: probeId, hour: { $gte: from } } },
    { $group: { _id: null, count: { $sum: 1 }, last: { $max: '$hour' } } },
  ]);
  return rows.length ? { count: rows[0].count, last: rows[0].last } : { count: 0, last: null };
};

AtlasSeries.loadHours = function (sourceId, seriesKey, probeId, from, to) {
  return AtlasSeries
    .find({ sourceId: String(sourceId), seriesKey: seriesKey, probeId: probeId, hour: { $gte: from, $lte: to } })
    .sort({ hour: 1 })
    .lean()
    .exec();
};

module.exports = AtlasSeries;
