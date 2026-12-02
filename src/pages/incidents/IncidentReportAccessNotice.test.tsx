import { afterEach, beforeEach, expect, test } from "@jest/globals";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import type { IncidentReportCounts } from "../../api/reports/types";
import IncidentReportAccessNotice from "./IncidentReportAccessNotice";

let container: HTMLDivElement;
beforeEach(() => { container = document.createElement("div"); document.body.appendChild(container); });
afterEach(() => { act(() => { ReactDOM.unmountComponentAtNode(container); }); container.remove(); });
const render = (counts?: IncidentReportCounts) =>
  // eslint-disable-next-line testing-library/no-unnecessary-act -- ReactDOM.render requires act; Testing Library is not used.
  act(() => { ReactDOM.render(<IncidentReportAccessNotice counts={counts} />, container); });

test("renders nothing when no reports are restricted", () => {
  render(undefined);
  expect(container.innerHTML).toBe("");
  render({ total: 2, visible: 2, restricted: 0 });
  expect(container.innerHTML).toBe("");
});

test("uses the singular for one report", () => {
  render({ total: 2, visible: 1, restricted: 1 });
  const notice = container.querySelector('[role="status"]');
  expect(notice?.textContent).toBe("1 report accessible");
  expect(notice?.getAttribute("title")).toBe("1 report hidden by source permissions.");
});

test("uses the plural for more than one report", () => {
  render({ total: 5, visible: 3, restricted: 2 });
  const notice = container.querySelector('[role="status"]');
  expect(notice?.textContent).toBe("3 reports accessible");
  expect(notice?.getAttribute("title")).toBe("2 reports hidden by source permissions.");
});
