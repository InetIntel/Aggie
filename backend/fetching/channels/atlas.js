'use strict';

// RIPE Atlas channel. A feed is a list of measurement rows of two kinds:
//  - no probeIds: an all-probe measurement (ping, DNS, SSL certificate, HTTP or NTP). Each finished
//    run becomes a summary report, and a run that breaks a rule also raises an alert.
//  - with probeIds: a series for those probes (an anchor). Results are kept as hourly
//    roll-ups and an alert is raised per AS on an RTT spike, failing pings or a disconnect.
// The rules are in ../atlasAlerts.js.

const { PollChannel } = require('downstream');
const { default: SocialMediaPost } = require('downstream/build/builtin/post');
const countries = require('i18n-iso-countries');
const atlasApi = require('../atlasApi');
const { MEASUREMENT_TYPES, parseResults, targetOf } = require('../atlasParse');
const { bucketBounds, summarizeBucket } = require('../atlasSummary');
const { HOUR_MS, DAY_MS, hourStart, foldHourly, buildChart } = require('../atlasSeries');
const {
  resolveThresholds,
  baselineFrom,
  evaluateAnchor,
  evaluateRun,
  decideEpisode,
  scopeKey,
} = require('../atlasAlerts');
const { buildEventAggKeyBase } = require('../utils/iodaUtils');
const { DATA_SOURCES, API_LINKED_PAGE_URLS } = require('../../config/fetching/externalApis');

countries.registerLocale(require('i18n-iso-countries/langs/en.json'));

const ATLAS_BASE = API_LINKED_PAGE_URLS.ATLAS.BASE;
const PROBE_CC = 'IR';
// Atlas publishes results some minutes after the probe runs; a run is judged after this.
const RESULT_LAG_SECONDS = 45 * 60;
// Longest catch-up after downtime, and the most runs one poll goes through.
const MAX_CATCH_UP_SECONDS = 48 * 60 * 60;
const MAX_RUNS_PER_POLL = 24;
const FAILURE_REPEAT_MS = 60 * 60 * 1000;
const REQUEST_GAP_MS = 250;
// New series are filled with their baseline history a few at a time, so adding a
// whole anchor does not become hundreds of requests in one poll.
const FILLS_PER_POLL = 8;
// Polls with no result at all before a series is reported as probably misconfigured.
const EMPTY_POLLS_BEFORE_WARNING = 2;
const STATUS_CACHE_MS = 6 * 60 * 60 * 1000;

const rowKey = (row) => `m${row.measurementId}`;

function normalizeRows(measurements) {
  const seen = new Set();
  const rows = [];
  (measurements || []).forEach((raw) => {
    const measurementId = Number(raw && raw.measurementId);
    if (!Number.isInteger(measurementId) || measurementId <= 0) return; // empty rows are skipped
    const probeIds = [...new Set((raw.probeIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0))]
      .sort((a, b) => a - b);
    const dedupe = `${measurementId}:${probeIds.join(',')}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    rows.push({
      label: raw.label || `Measurement ${measurementId}`,
      measurementId,
      measurementType: MEASUREMENT_TYPES.includes(raw.measurementType) ? raw.measurementType : 'ping',
      probeIds,
      af: raw.af || null,
      target: raw.target || null,
      family: raw.family || null,
    });
  });
  return rows;
}

const TYPE_TEXT = {
  ping: { noun: 'ping to', ok: 'got a reply', fail: 'got no reply', rtt: 'median round trip' },
  dns: { noun: 'DNS lookup of', ok: 'resolved it', fail: 'could not resolve it', rtt: 'median answer time' },
  sslcert: { noun: 'SSL certificate check of', ok: 'got a certificate', fail: 'could not get a certificate', rtt: 'median connection time' },
  http: { noun: 'HTTP request to', ok: 'got a successful response', fail: 'got no successful response', rtt: 'median response time' },
  ntp: { noun: 'NTP query to', ok: 'got a time reply', fail: 'got no time reply', rtt: 'median round trip' },
};

const CERT_PROBLEM_TEXT = {
  expired: 'expired',
  not_yet_valid: 'not valid yet',
  name_mismatch: 'wrong name',
  self_signed: 'self-signed',
  untrusted: 'untrusted issuer',
};

const measurementPhrase = (type, target) => `${TYPE_TEXT[type].noun} ${target}`;

const ms = (value) => `${Math.round(value)} ms`;

// No times in the text; the UI formats them for each viewer.
function describeRunAlert({ type, target, countryName, scope, certProblems = {} }) {
  const noun = measurementPhrase(type, target);
  const where = scope.level === 'asn' ? `AS${scope.asn}` : countryName;
  const main = scope.reasons[0];
  if (main.kind === 'no_results') return `RIPE Atlas ${noun}: no probes in ${where} reported results`;
  if (main.kind === 'low_participation') {
    return `RIPE Atlas ${noun}: only ${main.reported} probes in ${where} reported results, usually about ${Math.round(main.expected)}`;
  }
  if (main.kind === 'rtt_spike') {
    return `RIPE Atlas ${noun}: ${TYPE_TEXT[type].rtt} in ${where} rose to ${ms(main.rtt)}, usually about ${ms(main.baseline)}`;
  }
  if (main.kind === 'invalid_cert') {
    // The problem list covers the whole run, so it is left out of a single network's alert.
    const names = scope.level === 'asn' ? [] : Object.keys(certProblems).map((p) => CERT_PROBLEM_TEXT[p] || p);
    const why = names.length ? ` (${names.join(', ')})` : '';
    return `RIPE Atlas ${noun}: ${main.invalid} of ${main.received} probes in ${where} received an invalid certificate${why}`;
  }
  return `RIPE Atlas ${noun}: ${main.failed} of ${main.reported} probes in ${where} ${TYPE_TEXT[type].fail}`;
}

function describeRunSummary({ type, target, countryName, summary }) {
  const noun = measurementPhrase(type, target);
  if (summary.probesReported === 0) return `RIPE Atlas ${noun}: no probes in ${countryName} reported results`;
  const verb = TYPE_TEXT[type].ok;
  const pct = Math.round((summary.okCount / summary.probesReported) * 100);
  return `RIPE Atlas ${noun}: ${summary.okCount} of ${summary.probesReported} probes in ${countryName} ${verb} (${pct}%)`;
}

function otherTargets(list) {
  if (list.length < 2) return '';
  return ` and ${list.length - 1} other target${list.length > 2 ? 's' : ''}`;
}

function describeAnchorAlert({ asn, evaluation }) {
  const head = `RIPE Atlas anchor AS${asn}`;
  if (evaluation.kind === 'disconnect') return `${head}: the anchor stopped reporting and is disconnected`;
  if (evaluation.kind === 'no_results') return `${head}: no results received although the anchor is connected`;
  if (evaluation.kind === 'rtt_spike') {
    const spikes = evaluation.affected.filter((a) => a.spike).sort((a, b) => b.spike.factor - a.spike.factor);
    const top = spikes[0];
    return `${head}: RTT up to ${ms(top.spike.peak)} on ${top.label}${otherTargets(spikes)}, ${top.spike.factor.toFixed(1)}x the usual ${ms(top.spike.baseline)}`;
  }
  const failures = evaluation.affected.filter((a) => a.failure).sort((a, b) => b.failure.failedShare - a.failure.failedShare);
  const worst = failures[0];
  return `${head}: ${Math.round(worst.failure.failedShare * 100)}% of pings to ${worst.label}${otherTargets(failures)} failed`;
}

function defaultStore() {
  const Report = require('../../models/report');
  const AtlasSeries = require('../../models/atlasSeries');
  const Source = require('../../models/source');
  const raw = (path) => `metadata.rawAPIResponse.${path}`;

  return {
    reportExists: (guid) => Report.exists({ guid }),
    findOpenAlerts: (alertKeyBase) => Report.find({
      [raw('alertKeyBase')]: alertKeyBase,
      isOutageOngoing: true,
    }).lean().exec(),
    alertRanges: async (alertKeyBase, scope, sinceMs) => {
      const docs = await Report.find({
        [raw('alertKeyBase')]: alertKeyBase,
        [raw('scopeKey')]: scope,
        $or: [{ outageEndedAt: null }, { outageEndedAt: { $gte: new Date(sinceMs) } }],
      }, 'outageStartedAt outageEndedAt').lean().exec();
      return docs.map((d) => ({
        start: d.outageStartedAt ? new Date(d.outageStartedAt).getTime() : 0,
        end: d.outageEndedAt ? new Date(d.outageEndedAt).getTime() : Infinity,
      }));
    },
    // Saves through a loaded doc so report:updated fires.
    updateReport: async (guid, { fields = {}, raw: rawPatch = {} }) => {
      const doc = await Report.findOne({ guid });
      if (!doc) return false;
      Object.assign(doc, fields);
      doc.metadata = doc.metadata || {};
      doc.metadata.rawAPIResponse = { ...(doc.metadata.rawAPIResponse || {}), ...rawPatch };
      doc.markModified('metadata');
      await doc.save();
      return true;
    },
    recentSummaries: async (summaryBase, beforeSec, limit) => {
      const docs = await Report.find({
        [raw('summaryBase')]: summaryBase,
        [raw('bucketStart')]: { $lt: beforeSec },
      }, raw('summary') + ' ' + raw('bucketStart')).sort({ [raw('bucketStart')]: -1 }).limit(limit).lean().exec();
      return docs.map((d) => d.metadata.rawAPIResponse);
    },
    latestSummary: async (sourceId, type) => {
      const doc = await Report.findOne({
        [raw('kind')]: 'run_summary',
        [raw('sourceId')]: String(sourceId),
        [raw('measurementType')]: type,
      }, 'metadata').sort({ authoredAt: -1 }).lean().exec();
      return doc ? doc.metadata.rawAPIResponse : null;
    },
    saveHours: (...args) => AtlasSeries.saveHours(...args),
    loadHours: (...args) => AtlasSeries.loadHours(...args),
    coverage: (...args) => AtlasSeries.coverage(...args),
    logWarning: async (sourceId, message) => {
      const source = await Source.findById(sourceId);
      if (source) await source.logEvent('warning', message);
    },
  };
}

class AtlasChannel extends PollChannel {
  static INTERVAL = 15 * 60 * 1000;

  #failures = new Map(); // message -> when it was last logged as a feed warning
  #emptyPolls = new Map(); // series -> polls in a row that returned nothing
  #filled = new Set(); // series whose baseline history has been fetched
  #statusCache = new Map(); // measurement id -> { at, ongoing }
  #fillsLeft = FILLS_PER_POLL;

  constructor(options) {
    const sourceId = options.sourceId ? String(options.sourceId) : 'new';
    super({ ...options, namespace: options.namespace || `atlas-${sourceId}` });

    this.options = options;
    this.sourceId = sourceId;
    this.rows = normalizeRows(options.measurements);
    this.th = resolveThresholds(options.thresholds);
    this.parseOptions = options.parseOptions;
    this.probeCC = (options.probeCC || PROBE_CC).toUpperCase();
    this.countryName = countries.getName(this.probeCC, 'en') || this.probeCC;
    this.watchedAsns = (options.asns || []).map(Number).filter((asn) => asn > 0);
    this.interval = options.interval || AtlasChannel.INTERVAL;
    this.lastTimestamp = options.lastTimestamp ? new Date(options.lastTimestamp) : null;
    this.api = options.api || atlasApi;
    this.store = options.store || defaultStore();
    this.now = options.now || (() => new Date());
    this.pause = options.pause || ((delay) => new Promise((resolve) => setTimeout(resolve, delay)));
  }

  isWatched(asn) {
    return this.watchedAsns.length === 0 || this.watchedAsns.includes(Number(asn));
  }

  // Probes outside the feed's country are ignored. A probe Atlas can't place stays in.
  inCountry(probe) {
    return !probe || !probe.countryCode || probe.countryCode.toUpperCase() === this.probeCC;
  }

  // Logs a feed warning at most once an hour per message.
  async reportFailure(label, error) {
    const message = `RIPE Atlas ${label}: ${error.message}`;
    console.error(`[Fetching-channel-Atlas] ${message}`);
    const last = this.#failures.get(message);
    if (last && Date.now() - last < FAILURE_REPEAT_MS) return;
    this.#failures.set(message, Date.now());
    try {
      if (this.sourceId !== 'new') await this.store.logWarning(this.sourceId, message);
    } catch (logError) {
      console.error(`[Fetching-channel-Atlas] Could not record warning: ${logError.message}`);
    }
  }

  // A failed row is skipped, never read as silence. The cursor only moves when every row
  // worked, so the next poll covers the gap.
  async fetch() {
    const posts = [];
    const nowSec = Math.floor(this.now().getTime() / 1000);
    let allOk = true;
    this.#fillsLeft = FILLS_PER_POLL;

    for (const row of this.rows.filter((r) => r.probeIds.length === 0)) {
      try {
        posts.push(...await this.pollSummaryRow(row, nowSec));
      } catch (error) {
        allOk = false;
        await this.reportFailure(`measurement ${row.measurementId}`, error);
      }
      await this.pause(REQUEST_GAP_MS);
    }

    const byProbe = new Map();
    this.rows.filter((r) => r.probeIds.length > 0).forEach((row) => {
      row.probeIds.forEach((probeId) => {
        byProbe.set(probeId, [...(byProbe.get(probeId) || []), row]);
      });
    });
    for (const [probeId, rows] of byProbe) {
      try {
        posts.push(...await this.pollAnchor(probeId, rows, nowSec));
      } catch (error) {
        allOk = false;
        await this.reportFailure(`probe ${probeId}`, error);
      }
    }

    if (allOk && typeof this.options.onFetch === 'function') {
      await this.options.onFetch(this.now());
    }
    return posts;
  }

  planBuckets(meta, nowSec) {
    const { start_time: startTime, interval } = meta;
    const spread = meta.spread || 0;
    const last = Math.floor((nowSec - startTime - spread - RESULT_LAG_SECONDS) / interval);
    const lastSeenSec = this.lastTimestamp ? Math.floor(this.lastTimestamp.getTime() / 1000) : nowSec;
    // Counted back from the runs that were ready then, not from the clock. Otherwise a
    // measurement that runs more often than the result lag would never have a run due.
    const fromSec = Math.min(lastSeenSec, nowSec - 2 * interval) - spread - RESULT_LAG_SECONDS;
    const maxBuckets = Math.min(Math.ceil(MAX_CATCH_UP_SECONDS / interval), MAX_RUNS_PER_POLL);
    const first = Math.max(0, Math.floor((fromSec - startTime) / interval), last - maxBuckets + 1);
    const buckets = [];
    for (let k = first; k <= last; k += 1) buckets.push(k);
    return buckets;
  }

  async pollSummaryRow(row, nowSec) {
    const meta = await this.api.fetchMeasurementMeta(row.measurementId);
    if (!MEASUREMENT_TYPES.includes(meta.type)) {
      throw new Error(`measurement type "${meta.type}" is not supported`);
    }
    if (!meta.interval || !meta.start_time) return []; // one-off measurements have no runs to follow

    // Built-in and other open-ended measurements have no fixed probe list, and following
    // thousands of probes run by run is not something this feed can do.
    const scheduled = meta.probes_scheduled || meta.participant_count || 0;
    if (!scheduled || scheduled > atlasApi.MAX_PROBES_PER_RUN) {
      const size = scheduled ? `${scheduled} probes` : 'no fixed set of probes';
      throw new Error(`measurement ${row.measurementId} has ${size}; add probe IDs to follow specific probes`);
    }

    const type = meta.type;
    const ongoing = !!(meta.status && meta.status.name === 'Ongoing');
    const target = targetOf(meta);
    const base = `atlas:${this.sourceId}:${row.measurementId}`;
    const posts = [];

    for (const index of this.planBuckets(meta, nowSec)) {
      const { start, end } = bucketBounds(meta, index);
      const guid = `${base}:summary:${start}`;
      if (await this.store.reportExists(guid)) continue;

      const rows = await this.api.fetchResults(row.measurementId, { start, stop: end });
      const probes = await this.api.fetchProbes(rows.map((r) => r.prb_id));
      const observations = parseResults(type, rows, this.parseOptions).filter((o) => this.inCountry(probes.get(o.probeId)));
      const summary = summarizeBucket({ observations, probes, type });

      const history = await this.store.recentSummaries(base, start, this.th.baselineRuns);
      const baseline = {
        probes: baselineFrom(history.map((h) => h.summary.probesReported)),
        rtt: history.length >= 3 ? baselineFrom(history.map((h) => h.summary.medianRtt)) : null,
      };

      const summaryPost = this.summaryPost({ row, meta, type, target, summary, start, end, guid, base });
      posts.push(summaryPost);
      this.enqueue(summaryPost);

      const firing = evaluateRun({ summary, baseline, measurementOngoing: ongoing, th: this.th })
        .filter((scope) => scope.level === 'country' || this.isWatched(scope.asn));
      posts.push(...await this.applyRunAlerts({ row, type, target, summary, firing, start, end, base, interval: meta.interval }));
    }
    return posts;
  }

  async applyRunAlerts({ row, type, target, summary, firing, start, end, base, interval }) {
    const open = await this.store.findOpenAlerts(base);
    const openByScope = new Map(open.map((report) => [report.metadata.rawAPIResponse.scopeKey, report]));
    const posts = [];

    for (const scope of firing) {
      const key = scopeKey(scope.level, scope.asn);
      const existing = openByScope.get(key);
      openByScope.delete(key);
      const text = describeRunAlert({
        type, target, countryName: this.countryName, scope, certProblems: summary.certProblems,
      });
      const decision = decideEpisode({ open: !!existing, firing: true });
      if (decision.action === 'update') {
        await this.store.updateReport(existing.guid, {
          fields: { content: text, fetchedAt: this.now() },
          raw: { kind: scope.kind, reasons: scope.reasons, summary: compactSummary(summary), lastFiringMs: start * 1000 },
        });
      } else {
        const post = this.runAlertPost({ row, type, target, summary, scope, key, text, start, end, base });
        posts.push(post);
        this.enqueue(post);
      }
    }

    // An open alert that didn't fire closes after recoveryRuns normal runs in a row.
    for (const report of openByScope.values()) {
      const lastFiringMs = report.metadata.rawAPIResponse.lastFiringMs || 0;
      const decision = decideEpisode({
        open: true,
        firing: false,
        lastFiringMs,
        nowMs: start * 1000,
        neededMs: this.th.recoveryRuns * interval * 1000,
      });
      if (decision.action !== 'close') continue;
      await this.store.updateReport(report.guid, {
        fields: { isOutageOngoing: false, outageEndedAt: new Date(lastFiringMs + interval * 1000) },
        raw: {},
      });
    }
    return posts;
  }

  summaryPost({ row, meta, type, target, summary, start, end, guid, base }) {
    const post = new SocialMediaPost({
      authoredAt: new Date(start * 1000),
      fetchedAt: this.now(),
      author: `RIPE Atlas ${row.label}`,
      content: describeRunSummary({ type, target, countryName: this.countryName, summary }),
      url: `${ATLAS_BASE}/measurements/${row.measurementId}`,
      platform: 'atlas',
      platformID: guid,
      raw: {
        kind: 'run_summary',
        dataSource: DATA_SOURCES.ATLAS,
        sourceId: this.sourceId,
        summaryBase: base,
        measurementId: row.measurementId,
        measurementType: type,
        label: row.label,
        target,
        measurementStatus: meta.status ? meta.status.name : null,
        bucketStart: start,
        bucketEnd: end,
        interval: meta.interval,
        summary,
        tagNames: this.tagNames(type),
      },
    });
    post.isOutageEvent = false;
    post.countryCode = this.probeCC;
    return post;
  }

  runAlertPost({ row, type, target, summary, scope, key, text, start, end, base }) {
    const guid = `${base}:alert:${key}:${scope.kind}:${start}`;
    const asnField = scope.level === 'asn' ? `as${scope.asn}` : null;
    const post = new SocialMediaPost({
      authoredAt: new Date(start * 1000),
      fetchedAt: this.now(),
      author: scope.level === 'asn' ? `RIPE Atlas AS${scope.asn}` : `RIPE Atlas ${row.label}`,
      content: text,
      url: `${ATLAS_BASE}/measurements/${row.measurementId}`,
      platform: 'atlas',
      platformID: guid,
      raw: {
        kind: scope.kind,
        entityLevel: scope.level === 'asn' ? 'AS' : 'Country',
        dataSource: DATA_SOURCES.ATLAS,
        sourceId: this.sourceId,
        alertKeyBase: base,
        scopeKey: key,
        measurementId: row.measurementId,
        measurementType: type,
        label: row.label,
        target,
        bucketStart: start,
        bucketEnd: end,
        reasons: scope.reasons,
        summary: compactSummary(summary),
        lastFiringMs: start * 1000,
        tagNames: this.tagNames(type),
      },
    });
    this.applyOutageFields(post, { asnField, startMs: start * 1000 });
    return post;
  }

  async pollAnchor(probeId, rows, nowSec) {
    const probe = await this.api.fetchProbe(probeId);
    const nowHour = hourStart(nowSec) - HOUR_MS; // the last complete hour

    // Fetch every series before judging, so a failed request can't look like a gap.
    // Stopped measurements are left out: they have no new results, which is not an outage.
    const live = [];
    for (const row of rows) {
      if (!await this.isOngoing(row.measurementId)) continue;
      await this.refreshSeries({ probeId, probe, row, nowHour, nowSec });
      live.push(row);
      await this.pause(REQUEST_GAP_MS);
    }

    if (!live.length || !probe.asn || !this.isWatched(probe.asn)) return [];
    return this.evaluateAnchorProbe({ probeId, rows: live, probe, nowHour, nowMs: nowSec * 1000 });
  }

  // Measurement status is cached for a few hours. If it can't be read, assume it is running.
  async isOngoing(measurementId) {
    const hit = this.#statusCache.get(measurementId);
    if (hit && Date.now() - hit.at < STATUS_CACHE_MS) return hit.ongoing;
    let ongoing = true;
    try {
      const meta = await this.api.fetchMeasurementMeta(measurementId);
      ongoing = !meta.status || meta.status.name === 'Ongoing';
      this.#statusCache.set(measurementId, { at: Date.now(), ongoing });
    } catch (error) {
      // keep polling; the next poll asks again
    }
    return ongoing;
  }

  // Brings one series up to date. A new series gets its baseline window filled first.
  // Otherwise the fetch starts at the last stored hour (3 hours back at least, 48 at most),
  // so time we were down doesn't leave a hole that reads as a disconnect.
  async refreshSeries({ probeId, probe, row, nowHour, nowSec }) {
    const key = rowKey(row);
    const id = `${key}:${probeId}`;
    const baselineStart = nowHour - (this.th.baselineDays + 1) * DAY_MS;
    const { count, last } = await this.store.coverage(this.sourceId, key, probeId, new Date(baselineStart));

    let fromMs = nowHour - 2 * HOUR_MS;
    let filling = false;
    if (count < this.th.minBaselineHours && !this.#filled.has(id) && this.#fillsLeft > 0) {
      this.#fillsLeft -= 1;
      filling = true;
      fromMs = baselineStart;
    } else if (last) {
      fromMs = Math.max(nowSec * 1000 - MAX_CATCH_UP_SECONDS * 1000, Math.min(fromMs, new Date(last).getTime()));
      fromMs = hourStart(fromMs / 1000);
    }

    const hours = await this.fetchHours(row, probeId, fromMs, nowSec);
    await this.store.saveHours(this.sourceId, key, probeId, probe.asn, hours);
    if (filling) this.#filled.add(id);
    await this.watchForEmpty({ id, row, probeId, hasData: count > 0 || hours.length > 0 });
  }

  // Results for one probe, a day per request.
  async fetchHours(row, probeId, fromMs, nowSec) {
    const observations = [];
    const endMs = nowSec * 1000;
    for (let from = fromMs; from < endMs; from += DAY_MS) {
      const results = await this.api.fetchResults(row.measurementId, {
        start: from / 1000,
        stop: Math.min(from + DAY_MS, endMs) / 1000,
        probeIds: [probeId],
      });
      observations.push(...parseResults(row.measurementType, results));
      if (from + DAY_MS < endMs) await this.pause(REQUEST_GAP_MS);
    }
    return foldHourly(observations);
  }

  // A probe that never returns anything for a measurement is probably a wrong ID.
  async watchForEmpty({ id, row, probeId, hasData }) {
    if (hasData) {
      this.#emptyPolls.delete(id);
      return;
    }
    const polls = (this.#emptyPolls.get(id) || 0) + 1;
    this.#emptyPolls.set(id, polls);
    if (polls === EMPTY_POLLS_BEFORE_WARNING) {
      await this.reportFailure(`probe ${probeId}`, new Error(
        `no results for measurement ${row.measurementId} (${row.label}); check that this probe runs it`
      ));
    }
  }

  async loadSeries(probeId, rows, nowHour, th = this.th) {
    const from = new Date(nowHour - (th.baselineDays + 1) * DAY_MS);
    return Promise.all(rows.map(async (row) => ({
      key: rowKey(row),
      label: row.label,
      row,
      hours: await this.store.loadHours(this.sourceId, rowKey(row), probeId, from, new Date(nowHour)),
    })));
  }

  async evaluateAnchorProbe({ probeId, rows, probe, nowHour, nowMs }) {
    const series = await this.loadSeries(probeId, rows, nowHour);
    const asn = probe.asn;
    const base = `atlas:${this.sourceId}:anchor:as${asn}`;
    const scope = `as${asn}`;

    const excludeRanges = await this.store.alertRanges(base, scope, nowHour - (this.th.baselineDays + 1) * DAY_MS);
    const evaluation = evaluateAnchor({ series, nowHour, probe, th: this.th, excludeRanges });

    const open = (await this.store.findOpenAlerts(base)).find((r) => r.metadata.rawAPIResponse.scopeKey === scope);
    const lastFiringMs = open ? open.metadata.rawAPIResponse.lastFiringMs || 0 : 0;
    const decision = decideEpisode({
      open: !!open,
      firing: evaluation.firing,
      lastFiringMs,
      nowMs: nowHour,
      neededMs: this.th.recoveryHours * HOUR_MS,
    });
    const chart = () => buildChart({
      series,
      anchorMs: nowHour,
      affectedKeys: evaluation.affected.map((a) => a.key),
      alertStartMs: evaluation.startMs,
      disconnectedFromMs: evaluation.kind === 'disconnect' ? evaluation.startMs : null,
    });

    if (decision.action === 'open') {
      const post = await this.anchorAlertPost({ probeId, probe, base, scope, evaluation, series, chart: chart(), nowHour });
      this.enqueue(post);
      return [post];
    }
    if (decision.action === 'update') {
      await this.store.updateReport(open.guid, {
        fields: { content: describeAnchorAlert({ asn, evaluation }), fetchedAt: this.now() },
        raw: {
          kind: evaluation.kind,
          reasons: evaluation.reasons,
          affected: affectedForReport(evaluation, series),
          lastFiringMs: nowHour,
          chart: { ...chart(), fetchedAt: this.now().toISOString() },
        },
      });
    } else if (decision.action === 'close') {
      const endMs = lastFiringMs + HOUR_MS;
      const startMs = open.outageStartedAt && new Date(open.outageStartedAt).getTime();
      const closedChart = buildChart({ series, anchorMs: nowHour, affectedKeys: [], alertStartMs: startMs, alertEndMs: endMs });
      await this.store.updateReport(open.guid, {
        fields: { isOutageOngoing: false, outageEndedAt: new Date(endMs) },
        raw: { chart: { ...closedChart, fetchedAt: this.now().toISOString() } },
      });
    }
    return [];
  }

  async anchorAlertPost({ probeId, probe, base, scope, evaluation, series, chart, nowHour }) {
    const asn = probe.asn;
    const guid = `${base}:${evaluation.kind}:${Math.floor(evaluation.startMs / 1000)}`;
    const dns = await this.dnsContext(asn, probe);
    const post = new SocialMediaPost({
      authoredAt: new Date(evaluation.startMs),
      fetchedAt: this.now(),
      author: `RIPE Atlas AS${asn}`,
      content: describeAnchorAlert({ asn, evaluation }),
      url: `${ATLAS_BASE}/probes/${probeId}/overview`,
      platform: 'atlas',
      platformID: guid,
      raw: {
        kind: evaluation.kind,
        entityLevel: 'AS',
        dataSource: DATA_SOURCES.ATLAS,
        sourceId: this.sourceId,
        alertKeyBase: base,
        scopeKey: scope,
        mode: 'anchor',
        probeId,
        probeStatus: probe.status,
        networkName: probe.description || null,
        asn,
        reasons: evaluation.reasons,
        affected: affectedForReport(evaluation, series),
        lastFiringMs: nowHour,
        dns,
        links: anchorLinks(probeId),
        chart: { ...chart, fetchedAt: this.now().toISOString() },
        tagNames: this.tagNames('anchor'),
      },
    });
    this.applyOutageFields(post, { asnField: `as${asn}`, startMs: evaluation.startMs });
    return post;
  }

  // DNS context for an alert: the anchor's own tags, and the latest DNS run if it had
  // probes in this AS. Never an alert on its own.
  async dnsContext(asn, probe) {
    const tagged = (slug) => (probe.tags || []).includes(slug);
    const context = {
      probeTags: {
        resolvesA: tagged('system-resolves-a-correctly'),
        resolvesAAAA: tagged('system-resolves-aaaa-correctly'),
        ipv4Works: tagged('system-ipv4-works'),
        ipv6Works: tagged('system-ipv6-works'),
      },
      measurement: null,
    };
    try {
      const latest = await this.store.latestSummary(this.sourceId, 'dns');
      const row = latest && latest.summary.asns.find((a) => Number(a.asn) === Number(asn));
      if (row) {
        context.measurement = {
          measurementId: latest.measurementId,
          bucketStart: latest.bucketStart,
          probesInAs: row.reported,
          resolved: row.ok,
        };
      }
    } catch (error) {
      // Optional; the alert is still worth raising.
    }
    return context;
  }

  tagNames(kind) {
    const tag = {
      anchor: 'Anchor',
      ping: 'Ping',
      dns: 'DNS',
      sslcert: 'SSL',
      http: 'HTTP',
      ntp: 'NTP',
    }[kind];
    return tag ? [tag] : [];
  }

  applyOutageFields(post, { asnField, startMs }) {
    post.isOutageEvent = true;
    post.isAsnScoped = !!asnField;
    post.countryCode = this.probeCC;
    if (asnField) post.asn = asnField;
    post.geoScope = this.countryName;
    post.outageStartedAt = new Date(startMs);
    post.outageEndedAt = null;
    post.isOutageOngoing = true;
    post.eventAggKeyBase = buildEventAggKeyBase({ asn: asnField, geoScope: this.countryName });
  }
}

function compactSummary(summary) {
  const { failedProbes, ...rest } = summary;
  return { ...rest, failedProbes: (failedProbes || []).slice(0, 20) };
}

function affectedForReport(evaluation, series) {
  return evaluation.affected.map((a) => {
    const row = (series.find((s) => s.key === a.key) || {}).row || {};
    return {
      key: a.key,
      label: a.label,
      target: row.target || null,
      af: row.af || null,
      baseline: a.spike ? a.spike.baseline : a.baseline,
      peak: a.spike ? a.spike.peak : null,
      factor: a.spike ? a.spike.factor : null,
      failedShare: a.failure ? a.failure.failedShare : null,
    };
  });
}

function anchorLinks(probeId) {
  return {
    overview: `${ATLAS_BASE}/probes/${probeId}/overview`,
    wellKnown: `${ATLAS_BASE}/probes/${probeId}/results/wellknown?targets=google,facebook,wikipedia`,
    builtins4: `${ATLAS_BASE}/probes/${probeId}/results/builtins4`,
    builtins6: `${ATLAS_BASE}/probes/${probeId}/results/builtins6`,
  };
}

module.exports = AtlasChannel;
module.exports.normalizeRows = normalizeRows;
module.exports.describeAnchorAlert = describeAnchorAlert;
module.exports.describeRunAlert = describeRunAlert;
module.exports.describeRunSummary = describeRunSummary;
module.exports.defaultStore = defaultStore;
module.exports.rowKey = rowKey;
