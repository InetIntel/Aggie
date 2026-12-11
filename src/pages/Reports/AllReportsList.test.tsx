import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AllReportsList from "./AllReportsList";

// Fake reports. The chart image is present, so the page makes no chart prefetch.
const makeReports = (n: number) => ({
  total: n,
  results: Array.from({ length: n }, (_, i) => ({
    _id: `r${i}`,
    metadata: { rawAPIResponse: { image: "x" } },
  })),
});
let mockData = makeReports(0);

jest.mock("../../api/reports", () => ({
  getReports: async () => mockData,
  getReport: async () => ({}),
}));

// jsdom has no ResizeObserver.
jest.mock("../../hooks/useMeasuredHeight", () => ({
  useMeasuredHeight: () => ({ ref: { current: null }, height: 0 }),
}));

// Replace the child components with stubs, so the test checks only the
// selection and compare logic of the page.
jest.mock("./components/ReportsFilters", () => (props: any) => (
  <div>{props.headerElement}</div>
));
jest.mock("./components/MultiSelectActions", () => () => null);
jest.mock("./TableView/ReportsTable", () => (props: any) => (
  <div data-testid='table' data-alerts={String(props.alerts)} />
));
jest.mock("../../components/Pagination", () => () => null);
jest.mock("./components/ReportListItem", () => (props: any) => (
  <div
    data-testid='row'
    data-checked={String(props.isChecked)}
    onClick={props.onCheckChange}
  />
));
jest.mock("./TableView/ReportsCompareModal", () => (props: any) =>
  props.isOpen ? (
    <div data-testid='compare-modal'>{props.reports.length}</div>
  ) : null
);

const LIMIT_MESSAGE = "Select up to 6 alerts to compare.";

let container: HTMLDivElement;

beforeEach(() => {
  sessionStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  ReactDOM.unmountComponentAtNode(container);
  container.remove();
});

async function render(count: number, path = "/alerts?view=list") {
  const alerts = path.startsWith("/alerts");
  mockData = makeReports(count);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // The page drops the UI-only `view` param from the query key.
  client.setQueryData(["reports", alerts ? "alerts" : "mediaposts", ""], mockData);
  await act(async () => {
    ReactDOM.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <AllReportsList alerts={alerts} />
        </MemoryRouter>
      </QueryClientProvider>,
      container
    );
  });
  // Let the mount refetch settle so it can't resolve after unmount.
  await act(async () => {});
}

const findByText = (text: string) =>
  Array.from(container.querySelectorAll("button, span")).find(
    (el) => el.textContent?.trim() === text
  ) as HTMLButtonElement | undefined;

async function click(el: Element | undefined) {
  if (!el) throw new Error("element not found");
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

async function selectAllThenCompare(count: number) {
  await click(findByText("Select"));
  await click(findByText(`Select all on this page (${count})`));
  await click(findByText("Compare"));
}

const rows = () => container.querySelectorAll('[data-testid="row"]');
const checkedRows = () =>
  container.querySelectorAll('[data-testid="row"][data-checked="true"]').length;
const modal = () => container.querySelector('[data-testid="compare-modal"]');

test.each([2, 4, 6])(
  "select all (%i alerts), then Compare, opens the compare view with those alerts",
  async (count) => {
    await render(count);
    await selectAllThenCompare(count);

    expect(checkedRows()).toBe(count);
    expect(modal()?.textContent).toBe(String(count));
  }
);

test("select all (1 alert), then Compare, keeps it selected and starts compare mode", async () => {
  await render(1);
  await selectAllThenCompare(1);

  expect(checkedRows()).toBe(1);
  expect(modal()).toBeNull();
  // Compare mode is on: the toolbar shows the launch button and Cancel.
  expect(findByText("Compare 1 alert")?.disabled).toBe(true);
  expect(findByText("Cancel")).toBeTruthy();
});

test("select all (8 alerts), then Compare, keeps the selection, disables Compare and shows the limit message", async () => {
  await render(8);
  await selectAllThenCompare(8);

  expect(checkedRows()).toBe(8);
  expect(modal()).toBeNull();
  expect(findByText("Compare 8 alerts")?.disabled).toBe(true);
  expect(container.textContent).toContain(LIMIT_MESSAGE);
});

test("deselecting down to 6 enables Compare again and hides the limit message", async () => {
  await render(8);
  await selectAllThenCompare(8);

  await click(rows()[0]);
  expect(findByText("Compare 7 alerts")?.disabled).toBe(true);

  await click(rows()[1]);
  expect(checkedRows()).toBe(6);
  expect(findByText("Compare 6 alerts")?.disabled).toBe(false);
  expect(container.textContent).not.toContain(LIMIT_MESSAGE);
});

test("Cancel in compare mode clears the selection", async () => {
  await render(8);
  await selectAllThenCompare(8);

  await click(findByText("Cancel"));

  expect(checkedRows()).toBe(0);
  expect(findByText("Compare")).toBeTruthy();
});

test("social media posts show the list/table toggle but no compare toolbar", async () => {
  await render(2, "/mediaposts?view=list");

  expect(findByText("List")).toBeTruthy();
  expect(findByText("Table")).toBeTruthy();
  expect(findByText("Compare")).toBeUndefined();
});

test("social media posts render the table view with view=table", async () => {
  await render(2, "/mediaposts?view=table");

  const table = container.querySelector('[data-testid="table"]');
  expect(table?.getAttribute("data-alerts")).toBe("false");
  expect(rows().length).toBe(0);
});
