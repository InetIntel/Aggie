'use strict';

// Runs the anchor rules hour by hour over stored series, for the backfill and the backtest.
// There's no probe status for the past, so a gap in the data counts as a disconnect.

const { HOUR_MS, DAY_MS } = require('./atlasSeries');
const { resolveThresholds, evaluateAnchor, decideEpisode } = require('./atlasAlerts');

const toMs = (value) => (value instanceof Date ? value.getTime() : Number(value));

// series is [{ key, label, hours }] sorted by hour. Returns one episode per alert.
function replayAnchor({ series, fromMs, toMs: endMs, thresholds, status = null }) {
  const th = resolveThresholds(thresholds);
  const episodes = [];
  let open = null;
  const start = Math.ceil(fromMs / HOUR_MS) * HOUR_MS;

  for (let nowHour = start; nowHour <= endMs; nowHour += HOUR_MS) {
    // Only what the live channel would have had at this hour.
    const visible = series.map((s) => ({
      ...s,
      hours: s.hours.filter((h) => toMs(h.hour) <= nowHour && toMs(h.hour) >= nowHour - (th.baselineDays + 1) * DAY_MS),
    }));
    const excludeRanges = episodes.map((e) => ({ start: e.startMs, end: e.endMs === null ? Infinity : e.endMs }));
    const evaluation = evaluateAnchor({
      series: visible,
      nowHour,
      probe: status ? { status } : null,
      th,
      excludeRanges,
    });

    const decision = decideEpisode({
      open: !!open,
      firing: evaluation.firing,
      lastFiringMs: open ? open.lastFiringMs : 0,
      nowMs: nowHour,
      neededMs: th.recoveryHours * HOUR_MS,
    });

    if (decision.action === 'open') {
      open = {
        startMs: evaluation.startMs,
        endMs: null,
        kind: evaluation.kind,
        firstKind: evaluation.kind,
        lastFiringMs: nowHour,
        openedAtMs: nowHour,
        affected: evaluation.affected,
        reasons: evaluation.reasons,
        evaluation,
        firstEvaluation: evaluation, // what the alert looked like when it was raised
      };
      episodes.push(open);
    } else if (decision.action === 'update') {
      // A spike that turns into a disconnect stays one alert.
      if (evaluation.kind === 'disconnect' || evaluation.kind === 'no_results') open.kind = evaluation.kind;
      open.lastFiringMs = nowHour;
      if (evaluation.affected.length) open.affected = evaluation.affected;
      open.evaluation = evaluation;
    } else if (decision.action === 'close') {
      open.endMs = open.lastFiringMs + HOUR_MS;
      open = null;
    }
  }
  return episodes;
}

module.exports = { replayAnchor };
