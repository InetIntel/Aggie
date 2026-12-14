import { afterEach, beforeAll, beforeEach, expect, jest, test } from "@jest/globals";
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TimeAgo from "javascript-time-ago";
import en from "javascript-time-ago/locale/en.json";
import { ReportDateCell, ReportStartTimeCell } from "./ReportDateCells";

jest.mock("../../../api/session", () => ({ getSession: async () => ({}) }));

let container: HTMLDivElement;

beforeAll(() => {
  TimeAgo.addDefaultLocale(en);
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  ReactDOM.unmountComponentAtNode(container);
  container.remove();
});

async function render(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // UTC, 24h, DMY: deterministic output whatever zone the test machine is in.
  client.setQueryData(["session"], {
    preferences: { timeFormat: "24h", dateFormat: "DMY", timeZone: "utc" },
  });
  await act(async () => {
    ReactDOM.render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>, container);
  });
  return container.textContent;
}

const twoHoursAgo = () => new Date(Date.now() - 2 * 60 * 60 * 1000);
const hhmm = (d: Date) => d.toISOString().slice(11, 16);

test("date cell shows only the date for a past day", async () => {
  expect(await render(<ReportDateCell dateString='2026-11-16T15:46:00Z' />)).toBe("16/11/2026");
});

test("date cell shows Today for a timestamp from today", async () => {
  // Pick a time that is today in UTC, whatever time the test runs.
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  expect(await render(<ReportDateCell dateString={today.toISOString()} />)).toBe("Today");
});

test("start time cell shows only the time and zone for a past day", async () => {
  expect(await render(<ReportStartTimeCell dateString='2026-11-16T15:46:00Z' />)).toBe("15:46 UTC");
});

test("start time cell adds a relative age for today", async () => {
  const d = twoHoursAgo();
  // Skip near UTC midnight, where two hours ago is yesterday.
  if (d.getUTCDate() !== new Date().getUTCDate()) return;
  expect(await render(<ReportStartTimeCell dateString={d.toISOString()} />)).toBe(
    `2h ago (${hhmm(d)} UTC)`
  );
});

test("both cells show a dash when the date is missing", async () => {
  expect(await render(<ReportDateCell dateString={undefined} />)).toBe("—");
  expect(await render(<ReportStartTimeCell dateString='' />)).toBe("—");
});
