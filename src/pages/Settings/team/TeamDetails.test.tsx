import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as teamApi from "../../../api/teams";
import type { TeamDetailResponse } from "../../../api/teams/types";
import type { Session } from "../../../api/session/types";
import TeamDetails from "./TeamDetails";

jest.mock("../../../api/teams");
jest.mock("../../../api/session", () => ({ getSession: async () => ({ role: "admin" }) }));
jest.mock("../../../api/users", () => ({ searchTeamMemberCandidates: async () => [] }));

const admin: Session = {
  _id: "admin", username: "admin", email: "admin@example.com", role: "admin",
  provider: "local", hasDefaultPassword: false,
};

let container: HTMLDivElement;
let client: QueryClient;
let data: TeamDetailResponse;

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  data = {
    team: { _id: "team", name: "Response team", active: true, permissionLimits: { deny: [] } },
    members: [
      { _id: "admin", username: "Global admin", email: "admin@example.com", role: "admin", accountRole: "admin" },
      { _id: "member", username: "Monitor", email: "monitor@example.com", role: "monitor", accountRole: "monitor",
        teamRole: "monitor", teamPermissions: ["view data", "edit data"],
        teamPermissionOverrides: { allow: ["edit data"], deny: ["export kpis"] } },
    ],
  };
});

afterEach(() => {
  act(() => { ReactDOM.unmountComponentAtNode(container); });
  client.clear();
  container.remove();
});

async function render(session = admin) {
  client.setQueryData(["teams", "team"], data);
  client.setQueryData(["session"], session);
  client.setQueryData(["kpis"], {});
  jest.spyOn(teamApi, "getTeam").mockResolvedValue(data);
  // eslint-disable-next-line testing-library/no-unnecessary-act -- ReactDOM.render requires act; Testing Library is not used.
  await act(async () => {
    ReactDOM.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/settings/team/team?tab=advanced"]}>
          <Routes><Route path='/settings/team/:id' element={<TeamDetails session={session} />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>, container
    );
  });
}

function select(label: string) {
  const element = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
  if (!element) throw new Error(`Missing permission control: ${label}`);
  return element;
}

async function change(element: HTMLSelectElement, value: string) {
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 10));
  });
}

test("a KPI team limit preserves data limits and disables the corresponding member control", async () => {
  data.team.permissionLimits = { deny: ["manage incident access"] };
  await render();
  const updated: TeamDetailResponse = {
    ...data, team: { ...data.team, permissionLimits: { deny: ["manage incident access", "view team kpis"] } },
  };
  const update = jest.spyOn(teamApi, "updateTeamPermissionLimits").mockResolvedValue(updated);
  const control = container.querySelector<HTMLButtonElement>("[role='switch'][aria-label='Allow view team kpis']")
    || Array.from(container.querySelectorAll<HTMLButtonElement>("[role='switch']"))
      .find((button) => button.textContent === "Allow view team kpis");
  if (!control) throw new Error("Missing KPI limit switch");
  await act(async () => {
    control.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 10));
  });
  expect(update).toHaveBeenCalledWith({ teamId: "team", deny: ["manage incident access", "view team kpis"] });
  expect(select("View team KPIs for Monitor").disabled).toBe(true);
  expect(select("Export team KPIs for Monitor").disabled).toBe(false);
});

test("a KPI member override preserves data overrides and refreshes session and KPI queries", async () => {
  await render();
  const updated: TeamDetailResponse = {
    ...data, members: data.members.map((member) => member._id !== "member" ? member : {
      ...member, teamPermissions: ["view data", "edit data", "view team kpis"],
      teamPermissionOverrides: { allow: ["edit data", "view team kpis"], deny: ["export kpis"] },
    }),
  };
  const update = jest.spyOn(teamApi, "updateTeamMemberPermissions").mockResolvedValue(updated);
  const invalidate = jest.spyOn(client, "invalidateQueries");
  await change(select("View team KPIs for Monitor"), "allow");
  expect(update).toHaveBeenCalledWith({
    teamId: "team", userId: "member", allow: ["edit data", "view team kpis"], deny: ["export kpis"],
  });
  expect(select("View team KPIs for Monitor").value).toBe("allow");
  expect(select("Export team KPIs for Monitor").value).toBe("deny");
  expect(invalidate).toHaveBeenCalledWith(["session"]);
  expect(invalidate).toHaveBeenCalledWith(["kpis"]);
});

test("team leads cannot change team limits or another team lead's KPI exceptions", async () => {
  data.members.push({ _id: "lead", username: "Team lead", email: "lead@example.com", role: "monitor",
    accountRole: "monitor", teamRole: "team_lead", isTeamLead: true });
  await render({ ...admin, _id: "lead", role: "monitor", isTeamLead: true });
  expect(Array.from(container.querySelectorAll<HTMLButtonElement>("section[aria-labelledby='team-limits-heading'] [role='switch']"))
    .every((button) => button.disabled)).toBe(true);
  expect(select("View team KPIs for Team lead").disabled).toBe(true);
  expect(select("Export team KPIs for Team lead").disabled).toBe(true);
  expect(select("View team KPIs for Monitor").disabled).toBe(false);
});
