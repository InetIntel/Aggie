import { expect, test } from "@jest/globals";
import { formatIncidentDuration } from "./incidentDuration";

const now = new Date("2026-12-12T12:00:00Z").getTime();

test("shows the stored duration for an incident with an end time", () => {
  expect(
    formatIncidentDuration({
      incidentStartedAt: "2026-12-10T00:00:00Z",
      incidentEndedAt: "2026-12-11T03:00:00Z",
      incidentDurationSeconds: 27 * 3600,
    }, now)
  ).toBe("1d 3h");
});

test("calculates the duration from start and end when no duration is stored", () => {
  expect(
    formatIncidentDuration({
      incidentStartedAt: "2026-12-10T00:00:00Z",
      incidentEndedAt: "2026-12-10T02:30:00Z",
      incidentDurationSeconds: null,
    }, now)
  ).toBe("2h 30m");
});

test("shows 0m when start and end are the same", () => {
  const t = "2026-12-10T00:00:00Z";
  expect(formatIncidentDuration({ incidentStartedAt: t, incidentEndedAt: t, incidentDurationSeconds: 0 }, now)).toBe("0m");
});

test("shows the time so far for an incident with no end time", () => {
  expect(
    formatIncidentDuration({
      incidentStartedAt: "2026-12-10T09:15:00Z",
      incidentEndedAt: null,
      incidentDurationSeconds: null,
    }, now)
  ).toBe("Ongoing, 2d 2h 45m so far");
});

test("shows only Ongoing when there is no start time", () => {
  expect(formatIncidentDuration({ incidentStartedAt: null, incidentEndedAt: null }, now)).toBe("Ongoing");
});

test("shows only Ongoing when the start time is in the future", () => {
  expect(formatIncidentDuration({ incidentStartedAt: "2026-12-13T00:00:00Z", incidentEndedAt: null }, now)).toBe("Ongoing");
});
