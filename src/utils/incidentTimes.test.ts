import { expect, test } from "@jest/globals";
import { formatIncidentDuration, isIncidentOngoing, missingEndText } from "./incidentTimes";

const now = new Date("2026-12-12T12:00:00Z").getTime();

test("shows the duration for an incident with start and end times", () => {
  expect(
    formatIncidentDuration({ incidentStartedAt: "2026-12-10T00:00:00Z", incidentEndedAt: "2026-12-11T03:45:00Z" }, now)
  ).toBe("1d 3h 45m");
});

test("shows the same duration for open and closed incidents with an end time", () => {
  const times = { incidentStartedAt: "2026-12-10T00:00:00Z", incidentEndedAt: "2026-12-10T02:30:00Z" };
  expect(formatIncidentDuration({ ...times, closed: false }, now)).toBe("2h 30m");
  expect(formatIncidentDuration({ ...times, closed: true }, now)).toBe("2h 30m");
});

test("shows 0m when start and end are the same", () => {
  const t = "2026-12-10T00:00:00Z";
  expect(formatIncidentDuration({ incidentStartedAt: t, incidentEndedAt: t }, now)).toBe("0m");
});

test("shows the time so far for an open incident with no end time", () => {
  expect(formatIncidentDuration({ incidentStartedAt: "2026-12-10T09:15:00Z", incidentEndedAt: null }, now)).toBe(
    "Ongoing, 2d 2h 45m so far"
  );
});

test("shows Unknown for a closed incident with no end time", () => {
  const group = { incidentStartedAt: "2026-12-10T09:15:00Z", incidentEndedAt: null, closed: true };
  expect(formatIncidentDuration(group, now)).toBe("Unknown");
  expect(missingEndText(group)).toBe("Unknown");
  expect(isIncidentOngoing(group)).toBe(false);
});

test("shows only Ongoing for an open incident with no start time", () => {
  const group = { incidentStartedAt: null, incidentEndedAt: null };
  expect(formatIncidentDuration(group, now)).toBe("Ongoing");
  expect(missingEndText(group)).toBe("Present");
  expect(isIncidentOngoing(group)).toBe(true);
});

test("shows only Ongoing when the start time is in the future", () => {
  expect(formatIncidentDuration({ incidentStartedAt: "2026-12-13T00:00:00Z", incidentEndedAt: null }, now)).toBe(
    "Ongoing"
  );
});
