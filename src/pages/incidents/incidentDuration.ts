import { formatDurationFromSeconds } from "../../utils/format";

type IncidentTimes = {
  incidentStartedAt?: Date | string | null;
  incidentEndedAt?: Date | string | null;
  incidentDurationSeconds?: number | null;
};

const toTime = (value?: Date | string | null): number | null => {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
};

/**
 * Incident duration text for the incidents table and the incident detail view.
 *
 * - Start and end time: the stored duration, for example "2d 3h".
 * - Start time and no end time: "Ongoing, 2d 3h so far" (from start to now).
 * - No start time: "Ongoing".
 */
export function formatIncidentDuration(group: IncidentTimes, now: number = Date.now()): string {
  if (typeof group.incidentDurationSeconds === "number" && group.incidentDurationSeconds > 0) {
    return formatDurationFromSeconds(group.incidentDurationSeconds);
  }

  const start = toTime(group.incidentStartedAt);
  const end = toTime(group.incidentEndedAt);

  if (start !== null && end !== null && end >= start) {
    const seconds = Math.floor((end - start) / 1000);
    // formatDurationFromSeconds returns "Ongoing" for 0, which is wrong here.
    return seconds > 0 ? formatDurationFromSeconds(seconds) : "0m";
  }

  if (start !== null && end === null && now > start) {
    return `Ongoing, ${formatDurationFromSeconds(Math.floor((now - start) / 1000))} so far`;
  }

  return "Ongoing";
}
