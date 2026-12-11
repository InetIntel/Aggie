import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as groupApi from "../../../api/groups";
import type { Report, Reports } from "../../../api/reports/types";
import { IncidentAlertsList } from "./IncidentsTable";

jest.mock("../../../api/groups");
jest.mock("../Incident/GroupReportListItem", () => ({
  __esModule: true,
  default: ({ report }: { report: Report }) => <div data-report={report._id} />,
}));

let container: HTMLDivElement;
let client: QueryClient;

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => { ReactDOM.unmountComponentAtNode(container); });
  client.clear();
  container.remove();
});

const reports = (ids: string[], total: number, incidentReportCounts?: Reports["incidentReportCounts"]) =>
  ({ total, results: ids.map((_id) => ({ _id }) as Report), incidentReportCounts }) as Reports;

async function render(response: () => Promise<Reports>) {
  jest.spyOn(groupApi, "getGroupReports").mockImplementation(response);
  // eslint-disable-next-line testing-library/no-unnecessary-act -- ReactDOM.render requires act; Testing Library is not used.
  await act(async () => {
    ReactDOM.render(
      <QueryClientProvider client={client}>
        <MemoryRouter><IncidentAlertsList groupId='incident' /></MemoryRouter>
      </QueryClientProvider>, container
    );
  });
  // Let the query settle; React Query notifies on a later tick than act flushes.
  for (let tick = 0; tick < 20 && container.textContent?.includes("Loading"); tick += 1) {
    // eslint-disable-next-line no-loop-func, testing-library/no-unnecessary-act -- each tick must flush in act.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  }
}

test("shows an error card when the reports request fails", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  await render(() => Promise.reject(new Error("failed")));
  expect(container.textContent).toContain("500 Error");
});

test("explains when every report is hidden by source permissions", async () => {
  await render(() => Promise.resolve(reports([], 0, { total: 2, visible: 0, restricted: 2 })));
  expect(container.querySelector('[role="status"]')?.textContent).toBe("0 reports accessible");
  expect(container.textContent).toContain("No accessible reports.");
});

test("shows the plain empty state when the incident has no reports", async () => {
  await render(() => Promise.resolve(reports([], 0)));
  expect(container.textContent).toContain("No reports.");
  expect(container.querySelector('[role="status"]')).toBeNull();
});

test("links to the incident when only part of the reports are shown", async () => {
  await render(() => Promise.resolve(reports(["a", "b"], 5)));
  expect(container.querySelectorAll("[data-report]")).toHaveLength(2);
  const link = container.querySelector("a");
  expect(link?.getAttribute("href")).toBe("/incidents/incident");
  expect(link?.textContent).toContain("Showing 2 of 5 available reports");
});

test("shows no link when every report is shown", async () => {
  await render(() => Promise.resolve(reports(["a", "b"], 2)));
  expect(container.querySelector("a")).toBeNull();
});
