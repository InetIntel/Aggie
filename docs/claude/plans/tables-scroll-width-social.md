# Scrollable tables, wider pages, social media posts table

## Context

The alerts and incidents tables use `DataTable` (`src/components/DataTable/DataTable.tsx`). Today the table always fits its container. Columns collapse into "More Info" as the table gets narrow, and all widths shrink on a phone. The pages are capped at `max-w-screen-2xl` (1536px). The social media posts page (`/mediaposts`) has only a list view.

The maintainer wants:

1. Tables that scroll sideways inside their card. No column collapse. The page itself must never scroll sideways.
2. Wider pages: cap at 1920px.
3. A table view for social media posts.

Decisions made with the maintainer:

- Scroll: horizontal, no "More Info" collapse.
- Header: the card fills the visible height below the sticky filters bar. The card scrolls in both directions. The header sticks to the top of the card.
- Width cap: 1920px.
- Social media columns: Platform, Author, Content (2-line clamp + media count), Date, Status, Triage, Incident, Tags. Row actions and expanded detail are the same as alerts.
- Visual updates: deferred to a later pass.

## 1. `DataTable`: scroll instead of collapse

File: `src/components/DataTable/DataTable.tsx`, `types.ts`.

Remove (deletion, not addition):

- `collapsePriority`, `noSpillover`, `spilloverLabel` from `DataTableColumn` and from every column definition (`reportColumns.tsx`, `IncidentsTable.tsx`).
- The hidden-column logic: `hiddenIds`, `spilledColumns`, the "More Info" `<dl>` in the expanded row, the `hidden` classes, and `hasCollapsible`. `hasExpandable` becomes `!!expandedContent`.
- The scale-down branch in `computeFit`.

New `computeFit` (keep the name, export it for the test):

- Every column gets its `minWidth`. Select and actions keep their fixed widths.
- If the sum is less than the measured width, the `grow` column takes the extra width (same as today).
- Return the total width. Set it on the `<table>` as `style={{ width: total }}` (keep `table-fixed`). When the total is wider than the card, the card scrolls.
- `totalCols` = select + `columns.length` + trailing.

Wrapper card:

- Replace `overflow-clip` with `overflow-auto`. This also clips the rounded corners.
- Add `style={{ maxHeight: "calc(var(--main-view-h, 100svh) - var(--dt-sticky-top, 0px) - 1rem)" }}`.
- `STICKY_TH`: the header now sticks to the card, so use `top-0`. Remove the `stickyTop` style (`--dt-sticky-top` now only sets the card height).

Keep the actions in view:

- Trailing actions `<th>` and `<td>`: add `sticky right-0` and an opaque background. The `<td>` background must follow the row hover color (give the `<tr>` an explicit background and use `bg-inherit` on the cell). The `<th>` needs `z-20` so it sits over other header cells.

Expanded row:

- The `colSpan` cell spans the full table width. Wrap its content in a `sticky left-0` div with `width` = the measured card width (`containerWidth`, already measured). Pass it to `DataTableRow` as a prop. The detail then stays in view while the columns scroll.

Popouts are safe in a scroll box: header filters use `FloatingPortal` (`src/components/filters/FilterDropdown.tsx`), and "Add to incident" uses a headless-ui `Dialog` (portals).

## 2. Publish the page scroller height

File: `src/AppRouter.tsx` (the `<main id='main_view'>` element, about line 165).

- Measure `#main_view` with the existing `useMeasuredHeight` hook (`src/hooks/`).
- Set `style={{ "--main-view-h": `${height}px` }}` on it. The `DataTable` card reads this variable.

The hosts already publish `--dt-sticky-top` (`AllReportsList.tsx:398`, `incidents/index.tsx:160`). No change there.

## 3. Width cap 1920px

Replace `max-w-screen-2xl` with `max-w-[1920px]` in:

- `src/pages/Reports/index.tsx:49` (list) and `:67` (table)
- `src/pages/incidents/index.tsx:162`

List and table views keep the same width, so switching views does not jump.

## 4. Social media posts table

### View toggle on `/mediaposts`

The view is computed twice with the same logic (`src/pages/Reports/index.tsx:28-36`, `src/pages/Reports/AllReportsList.tsx:81-89`). Both force `"list"` when not alerts.

- Add one helper in `src/pages/Reports/` (for example `reportsView.ts`): `getReportsView(alerts, search)`. Storage key: `alerts:view` or `mediaposts:view`. Use it in both files.
- `AllReportsList.tsx`: remove the `alerts` gate on `viewToggle` (`:318`) and on the toggle row (`:480`). Keep the compare toolbar and the compare message alerts-only.
- Pass `alerts` to `ReportsTable`.

### `ReportsTable` (`src/pages/Reports/TableView/ReportsTable.tsx`)

- Add the prop `alerts: boolean`.
- `useQuery(["alert-filter-options"], getAlertFilterOptions, { enabled: alerts })`.
- Build columns with `buildReportColumns({ ..., alerts })`. Row actions and `ReportDetail compact` stay the same.

### Columns (`src/pages/Reports/TableView/reportColumns.tsx`)

`buildReportColumns` takes `alerts`. The platform, status, date, incident and triage columns are shared. The platform filter uses `ALERT_MEDIA_OPTIONS` or `SOCIAL_MEDIA_OPTIONS` (`src/api/common.ts`).

| Surface | Columns (display order) |
|---|---|
| Alerts | platform, status, date, source (ASN), incident (`grow`), signal, triage (no change) |
| Social media | platform, author, content (`grow`), date, status, triage, incident, tags |

New social media cells (proposed `minWidth`):

- `author` (160): use `renderAuthor(parseContentType(report), report)`. Export `renderAuthor` from `src/components/SocialMediaListItem/index.tsx`.
- `content` (360, `grow`): `report.content` with `line-clamp-2`, plus an image icon and count when there is media. Count from `renderImage(...).imagesCount` (export it from the same file).
- `tags` (180): `TagBadge` for each `report.smtcTags` id, matched with `useQuery(["tags"], getTags)`. Same code as `SocialMediaListItem/index.tsx:43-59`. No header filter (the filter bar already has tags).

## 5. Docs and memory

- `docs/claude/architecture/alerts-incidents-tables.md`: rewrite "Layout model", "Measured collapse", "Sticky header", "Anchoring" for the scroll model. Add a "Social media posts table" section. Mark the old "never scroll" spec as replaced.
- Memory `feedback_tables_never_overflow_horizontally.md`: update. The page must never scroll sideways. The table card may scroll inside itself (maintainer decision 2026-12-02).

## Tests

- `src/components/DataTable/DataTable.test.tsx` (new): unit test `computeFit`.
  - Columns wider than the card: each column keeps `minWidth`, total > card width.
  - Columns narrower than the card: the `grow` column takes the extra width, total = card width.
- `src/pages/Reports/AllReportsList.test.tsx` (extend): on `alerts={false}`, the view toggle shows. `?view=table` renders the table with the Author, Content and Tags headers and no ASN header.

## Verification

1. `npm run test:frontend` and `npm test`.
2. `npm run dev`, then at `https://localhost:8000`:
   - `/alerts?view=table`, `/incidents?view=table`, `/mediaposts?view=table`.
   - Make the window narrow. All columns stay. The card scrolls sideways. The page body does not scroll sideways.
   - Scroll down inside the card. The header stays at the top of the card. The actions column stays at the right edge.
   - Expand a row while scrolled sideways. The detail is in view.
   - Open a header filter and "Add to incident". Neither is clipped.
   - On a wide monitor the content stops at 1920px.
   - Light and dark mode.
