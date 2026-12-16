import { formatDurationFromSeconds } from "./format";

// Shared text rules for incident start, end, and duration. The incidents
// table, the incident detail view, and the timeline cards all use these, so
// the three views show the same text for the same incident.

export const UNKNOWN_TIME = "Unknown";
export const ONGOING = "Ongoing";
export const PRESENT = "Present";

export type IncidentTimes = {
  incidentStartedAt?: Date | string | null;
  incidentEndedAt?: Date | string | null;
  closed?: boolean;
};

const toTime = (value?: Date | string | null): number | null => {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
};

/** An open incident with no end time is ongoing. A closed one has an unknown end. */
export const isIncidentOngoing = (group: IncidentTimes) =>
  !group.closed && toTime(group.incidentEndedAt) === null;

/** Text to show in place of a missing start time. */
export const missingStartText = () => UNKNOWN_TIME;

/** Text to show in place of a missing end time: "Present" or "Unknown". */
export const missingEndText = (group: IncidentTimes) =>
  group.closed ? UNKNOWN_TIME : PRESENT;

const formatSeconds = (seconds: number) =>
  // formatDurationFromSeconds returns "Ongoing" for 0, which is wrong here.
  seconds > 0 ? formatDurationFromSeconds(seconds) : "0m";

/**
 * Incident duration text.
 *
 * - Start and end time: the duration, for example "1d 3h 45m".
 * - Open, start time, no end time: "Ongoing, 1d 3h 45m so far".
 * - Open, no start time (or a start in the future): "Ongoing".
 * - Closed, start or end time missing: "Unknown".
 */
export function formatIncidentDuration(group: IncidentTimes, now: number = Date.now()): string {
  const start = toTime(group.incidentStartedAt);
  const end = toTime(group.incidentEndedAt);

  if (start !== null && end !== null) {
    return end >= start ? formatSeconds(Math.floor((end - start) / 1000)) : UNKNOWN_TIME;
  }

  if (!isIncidentOngoing(group)) return UNKNOWN_TIME;

  if (start !== null && now > start) {
    return `${ONGOING}, ${formatSeconds(Math.floor((now - start) / 1000))} so far`;
  }
  return ONGOING;
}

/** true when the duration text is only a status word, not a measured time. */
export const isDurationPlaceholder = (text: string) => text === ONGOING || text === UNKNOWN_TIME;
