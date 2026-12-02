# Plan: add missing tests for fix/246-incident-report-access

## Context

Branch `fix/246-incident-report-access` (1 commit, `bbf97a4c`) adds incident report counts to `GET /api/report?groupId=...`. The response gets `incidentReportCounts: { total, visible, restricted }`. The UI shows a notice when source permissions hide reports, and shows "No accessible reports." when all reports are hidden.

Merge status, checked:

| Check | Result |
|-------|--------|
| Merge into `origin/development` | Clean (no conflicts). Branch base is `3bb4e713`; `development` has 10 newer commits. |
| `npm test` (backend) | 155 pass, 0 fail |
| `npm run test:frontend` | 4 suites, 39 pass |
| `npx tsc --noEmit` | 0 errors |
| Payload path | `serializeReportResponse` and `stripIncidentReferences` spread the payload, so the new key reaches the client. |

Gap: the commit adds no tests. The new logic has branches (count math, attach only after authorization, notice text, empty and partial list states). Each branch needs a test before merge.

## Tests to add

### 1. `backend/api/utils/reportCounts.test.js` (new)

Unit test for `countIncidentReports` in `backend/api/utils/reportCounts.js`.

- Stub `../../models/report` with the `vm.runInNewContext` pattern from `backend/api/controllers/tagController.test.js`. The stub `countDocuments(filter)` records each filter and returns `{ exec: () => Promise.resolve(n) }`.
- Use the real `./reportSourceAccess` (`combineReportFilters`) so the `$and` shape is tested.

Cases:

1. No access filter (`undefined` and `{}`): one count query on `{ _group: id }`; result is `{ total: n, visible: n, restricted: 0 }`.
2. Access filter present: the second query is `{ $and: [{ _group: id }, accessFilter] }`; `restricted = total - visible`.
3. `visible > total` (race between the two counts): `restricted` is `0`, not negative.

### 2. `backend/api/controllers/reportController.test.js` (new)

Contract test for `report_reports`: counts are attached only when `requireIncidentQueryAccess` set `req.incident`.

- Load the controller with `vm.runInNewContext` and a stub `require`, as in `tagController.test.js`. Unknown modules return `{}`.
- Stubs needed: `../utils/reportCounts` (`resolveUseDedup` returns `false`, `countIncidentReports` records calls and returns fixed counts), `../../models/query/report-query` (empty class), `../../models/report` (`queryReports` calls the handler with `{ total: 1, results: [] }`), `../utils/reportSourceAccess` (filter and access user), `../middlewares/scopedPermissionMiddlewares` (`resolvePermissionScope` returns `{ global: true }`), `../../access/reportIncidentReferences` (pass-through).

Cases:

1. `req.incident` set: `countIncidentReports` gets `req.incident._id` and the source access filter; the JSON has `incidentReportCounts`.
2. `req.incident` not set: `countIncidentReports` is not called; the JSON has no `incidentReportCounts` key.

### 3. `src/pages/incidents/IncidentReportAccessNotice.test.tsx` (new)

Component test. Follow the rules in CLAUDE.md (`@jest/globals`, `ReactDOM.render` + `act`).

Cases:

1. `counts` undefined: renders nothing.
2. `restricted: 0`: renders nothing.
3. `{ visible: 1, restricted: 1 }`: text "1 report accessible"; title "1 report hidden by source permissions."
4. `{ visible: 3, restricted: 2 }`: plural text and title; element has `role="status"`.

### 4. `src/pages/incidents/TableView/IncidentAlertsList.test.tsx` (new)

`IncidentAlertsList` in `src/pages/incidents/TableView/IncidentsTable.tsx` has the most new UI branches. It is not exported.

- Code change: add `export` to `const IncidentAlertsList` (one word). No other change to the component.
- `jest.mock("../../../api/groups")`. Render in `QueryClientProvider` (`retry: false`) and `MemoryRouter`, as in `src/pages/Settings/team/TeamDetails.test.tsx`.
- If `GroupReportListItem` pulls in modules that Jest cannot load, `jest.mock("../Incident/GroupReportListItem")` with a stub that renders the report `_id`.

Cases:

1. `getGroupReports` rejects: shows the `AxiosErrorCard` output.
2. No results, `restricted: 2`: shows notice and "No accessible reports."
3. No results, no counts: shows "No reports."
4. 2 results, `total: 5`: shows "Showing 2 of 5 available reports" link to `/incidents/<id>`.
5. 2 results, `total: 2`: no "Showing" link.

### Not in scope

- `src/pages/incidents/Incident/index.tsx` page test. The page has many queries and sockets; a test costs more than it protects. Check it by hand (see Verification).
- Access-control smoke matrix. The branch does not change roles or permissions.

## Review notes (no change unless you ask)

- Counts run on every infinite-scroll page, but the UI reads only `pages[0]`. That is 1 or 2 extra `countDocuments` per page. Optional fix: compute counts only when `page` is 0 or absent.
- If `groupId` is set but `parseQueryData` returns nothing, counts are computed and then discarded. This is low cost and rare.

## Steps

1. Copy this plan to `docs/claude/plans/246-incident-report-access-tests.md` (repo convention).
2. Merge `origin/development` into the branch (clean merge expected). Show the commit message before commit.
3. Add tests 1 to 4 and the one-word `export`.
4. Run the checks in Verification.
5. Commit with message `test: cover incident report access counts (#246)`. Do not push.

## Verification

1. `npm test`: all pass, including the 2 new backend files.
2. `CI=true npm run test:frontend -- --watchAll=false`: all pass, including the 2 new frontend files.
3. `npx tsc --noEmit -p .`: 0 errors.
4. Manual check (developer runs, `npm run dev`): log in as a user who cannot see 1 source in an incident. Open the incident page and the expanded row in the incidents table. Confirm the notice text, the "No accessible reports." text and the "Showing X of Y" link.
