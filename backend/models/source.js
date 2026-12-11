// Represents a single source of data, e.g. a single Facebook page or RSS feed.
// Sources keep track of any errors or warnings that are encountered during fetching.
// They also track how many of these errors have been 'read' so that the user can be notified if new errors
// have occurred since they last checked.
// The actual fetching is handled by the fetching module.

var database = require('../database');
var mongoose = database.mongoose;
var validator = require('validator');
var _ = require('lodash');
var sourceMediaValues = require('../config/models/sourceConfigs')
require('../error');

var EVENTS_TO_RETURN = 50;

var lengthValidator = function (str) {
  return validator.isLength(str, { min: 0, max: 80 })
}

var urlValidator = function (url) {
  return (
    url == null
    || typeof url !== 'string'
    || url === ''
    || validator.isURL(url)
  )
}


var sourceSchema = new mongoose.Schema({
  media: { type: String, enum: sourceMediaValues },
  nickname: { type: String, required: true, validate: lengthValidator, index: true },
  resource_id: String,
  url: { type: String, validate: urlValidator },
  keywords: String,
  regex: String,
  lists: String,
  // Structured per-media config. These sit alongside the legacy overloaded
  // keywords/lists/regex fields (which older sources still use) and are all
  // optional — an empty value means "current/default behavior" so existing
  // sources are unaffected.
  asns: { type: [Number], default: [] },   // IODA: narrow outages to these ASNs
  region: { type: String },                // IODA: narrow outages to this region code
  ooniTestName: { type: String },          // OONI: measurement test (default web_connectivity)
  ooniDomains: { type: [String], default: [] }, // OONI: watched domains
  ooniUseAllDomains: { type: Boolean, default: false }, // OONI: watch all domains instead of the list
  // RIPE Atlas: the measurements a feed watches. A row without probeIds is an
  // all-probe measurement (summarised per run); a row with probeIds is a time
  // series for those probes (e.g. an anchor). Editing the list recreates the channel.
  atlasMeasurements: {
    type: [{
      _id: false,
      label: { type: String },
      measurementId: { type: Number },
      measurementType: { type: String, enum: ['ping', 'dns', 'sslcert', 'http', 'ntp'] },
      probeIds: { type: [Number], default: [] },
      af: { type: Number },
      target: { type: String },
      family: { type: String },
    }],
    default: [],
  },
  atlasThresholds: { type: Object }, // RIPE Atlas: per-feed overrides of the alert thresholds
  enabled: { type: Boolean, default: true },
  events: { type: Array, default: [] },
  unreadErrorCount: { type: Number, default: 0 },
  lastReportDate: { type: Date, index: true, default: Date.now},
  lastReportDateSavedSearch: { type: Date, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false },
  tags: { type: [String], default: [] },
  countryCodes: {
    type: [{
      type: String,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 2,
    }],
    default: [],
  },
  credentials: { type: mongoose.Schema.Types.ObjectId, ref: 'Credentials', required: true },
  accessPolicy: {
    mode: {
      type: String,
      enum: ['public', 'restricted', 'public_until', 'country_restricted'],
      default: 'public',
      index: true,
    },
    teams: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      index: true,
    }],
    cutoffDate: {
      type: Date,
      default: null,
    },
  },
});

sourceSchema.pre('save', function (next) {
  // Do not allow changing media
  if (!this.isNew && this.isModified('media')) return next(new Error.Validation('source_media_change_not_allowed'));

  // The warnings view only uses the latest 50 events.
  if (this.events && this.events.length > EVENTS_TO_RETURN) {
    this.events = this.events.slice(-EVENTS_TO_RETURN);
  }

  // Notify when changing error count
  if (!this.isNew && this.isModified('unreadErrorCount')) {
    this._sourceErrorCountUpdated = true;
  }

  if (!this.isNew && this.isModified('enabled')) {
    this._sourceStatusChanged = true;
  }

  process.nextTick(next);
});

sourceSchema.post('save', function () {
  if (this._sourceStatusChanged) {
    // emit special events for the enabling & disabling of sources
    var event = this.enabled ? 'source:enable' : 'source:disable';
    sourceSchema.emit(event, { _id: this._id.toString() });
  } else {
    if (!this._silent) {
      sourceSchema.emit('source:save', { _id: this._id.toString() });
    }
  }

  if (this._sourceErrorCountUpdated) {
    sourceSchema.emit('sourceErrorCountUpdated');
  }
});

sourceSchema.pre('remove', function (next) {
  sourceSchema.emit('source:remove', { _id: this._id.toString() });
  if (this.media === 'atlas') {
    require('./atlasSeries').deleteMany({ sourceId: this._id.toString() }).exec().then(function () { next(); }, next);
    return;
  }
  next();
});

// Enable source
sourceSchema.methods.enable = function () {
  this.enabled = true;
};

// Disable source
sourceSchema.methods.disable = function () {
  this.enabled = false;
};

// Log events in source
sourceSchema.methods.logEvent = function (level, message) {
  this.events.push({
    datetime: new Date(),
    type: level,
    message: message,
  });
  // if (level === 'error') this.disable();
  this.unreadErrorCount++;
  this._silent = true;
  return this.save();
};

var Source = mongoose.model('Source', sourceSchema);

// Count the recent events shown in the warnings popup (the most recent 50).
// The warning badge uses this instead of `unreadErrorCount` (an unbounded
// cumulative tally) so the badge number matches the popup's list exactly.
Source.distinctErrorCount = function (events) {
  if (!events || !events.length) return 0;
  return events.slice(-EVENTS_TO_RETURN).length;
};

// Get latest unread error messages
Source.findByIdWithLatestEvents = function (_id, callback) {
  Source.findById(_id, function (err, source) {
    if (err) return callback(err);
    if (!source) return callback(null, null);
    if (source.events) {
      source.events = _.chain(source.events).sortBy('datetime').takeRight(EVENTS_TO_RETURN).value();
    }
    callback(null, source);
  });
};

// Reset unread error count back to zero
Source.resetUnreadErrorCount = function (_id, callback) {
  Source.findById(_id, '-events', function (err, source) {
    if (err) return callback(err);
    if (!source) return callback(null, null);
    if (source.unreadErrorCount === 0) return callback(null, source);
    source.unreadErrorCount = 0;
    source._silent = true;
    source.save(callback);
  });
};

// Determine total number of errors
Source.countAllErrors = function (callback) {
  var pipeline = [
    { $group: { _id: null, unreadErrorCount: { $sum: '$unreadErrorCount' } } }
  ];
  Source.aggregate(pipeline, function (err, total) {
    if (err) callback(err);
    else if (total.length === 0) callback(null, 0);
    else callback(null, total[0].unreadErrorCount);
  });
};

Source.getMediaValues = function () {
  return sourceMediaValues;
};
module.exports = Source;
