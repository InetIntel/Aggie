# Alerts, Incidents & Social Media tables

Three list surfaces use one generic, config-driven `DataTable`:

| Surface | Table file | Row type |
|---|---|---|
| Alerts | `src/pages/Reports/TableView/ReportsTable.tsx` (`alerts`) | `Report` |
| Social media posts | `src/pages/Reports/TableView/ReportsTable.tsx` (`alerts={false}`) | `Report` |
| Incidents | `src/pages/incidents/TableView/IncidentsTable.tsx` | `Group` |

This doc explains the shared component and how each surface uses it.

## Shared component: `DataTable`

Files: `src/components/DataTable/DataTable.tsx` and `src/components/DataTable/types.ts`.

A caller passes `columns: DataTableColumn<T>[]` and `data: T[]`. Column fields (`types.ts`):

- `id`, `header` (ReactNode), `cell: (row) => ReactNode`.
- `headerAction`, `headerActionIsLabel`: sort and filter controls in the header.
- `minWidth?: number`: the column width in px. The column never gets narrower than this.
- `grow?: boolean`: the one column that takes the extra width when the columns are narrower than the card.
- `thClassName`, `tdClassName`: alignment and content classes.

Other props: `getRowKey`, `rowActions`, `actionsColWidth` (px width of the trailing actions column), `expandedContent`, `selection`, `hideExpandBar`, `connectedExpanded`, `tableClassName`.

### Layout model: the card scrolls, the page does not

The markup is:

```
<div class="border rounded-lg overflow-auto" style="max-height: calc(...)">  // the scroll box
  <table class="table-fixed" style="width: <total>px; min-width: 100%">
```

- The table card is the scroll box in both directions. A table wider than the card scrolls sideways inside the card. The page itself never scrolls sideways.
- Columns do not collapse. Each column has the width `minWidth`. There is no "More Info" panel.
- `computeFit()` (exported, tested in `DataTable.test.tsx`) calculates the widths from the measured card width:
  - Each column gets its `minWidth`. The select column is 48px. The actions column is `actionsColWidth`.
  - When the sum is less than the card width, the `grow` column gets the extra width. A 6px margin (`FIT_SAFETY`) prevents a scrollbar from sub-pixel rounding.
  - It returns the total. The `<table>` gets this total as its width.
- `min-width: 100%` on the table fills the card when no column has `grow`.
- `table-fixed` makes the widths come from `minWidth`, not from the content. Data `<th>`s truncate and data `<td>`s clip (`overflow-hidden`).
- **Give every column a `minWidth`.** In fixed layout, Chromium shrinks an `auto`-width column to its min-content when a full-span (`colSpan`) row is present. An expanded row is such a row.
- `useMeasuredWidth` (`src/hooks/useMeasuredWidth.ts`) measures the card `clientWidth` with a `ResizeObserver`. The measurement does not include the vertical scrollbar.

Header filter dropdowns use a `FloatingPortal` (`src/components/filters/FilterDropdown.tsx`), and "Add to incident" is a headless-ui `Dialog`. Both render outside the card, so the scroll box does not clip them.

### Card height and sticky header

- The card `max-height` is `calc(var(--main-view-h) - var(--dt-sticky-top) - 1rem)`.
  - `--main-view-h`: the height of the page scroller `#main_view`. `src/AppRouter.tsx` measures it with `useMeasuredHeight` and sets the variable on `#main_view`. The fallback is `100svh`.
  - `--dt-sticky-top`: the height of the host page sticky filters bar. The host measures it with `useMeasuredHeight` (`AllReportsList.tsx`, `incidents/index.tsx`).
- The result: after the page scrolls the filters bar to the top, the card fills the rest of the visible page. Rows scroll inside the card. When the card reaches its last row, the page scrolls on to the pagination.
- `STICKY_TH` makes each `<th>` `sticky top-0`. The header sticks to the top of the card, because the card is the nearest scroll container. The bottom divider is an inset box-shadow, because a cell border does not move with a sticky cell.
- `overflow-auto` also clips the sticky header cells to the rounded corners of the card.

### Anchoring (card, width, no striping)

- Card classes: `border border-slate-300 rounded-lg bg-white dark:bg-gray-800 overflow-auto`.
- **Rows are not striped.** Rows are white or dark, with a teal hover and the `connectedExpanded` accent on the open row.
- **Width cap:** each host page centers the surface at `max-w-[1920px] mx-auto`. The list and table views use the same cap, so the width does not change when you switch views.

### Expanded rows

- `expandedContent(row)` renders **only when the row is expanded**. A `useQuery` in it fetches lazily, one row at a time. A row is expandable only when `expandedContent` is set.
- The detail cell has `colSpan={totalCols}`. `totalCols` is select + all columns + trailing.
- The detail cell spans the full table width, which can be wider than the card. Its content is in a `sticky left-0` div with `width` = the measured card width. The detail stays in view when the columns scroll sideways.
- Options: `hideExpandBar` (caret instead of a centered "View details" bar) and `connectedExpanded` (row and detail share one card and accent).

### Trailing actions/caret column

- The row actions (`rowActions`) and, with `hideExpandBar`, the expand caret render together in one trailing column. Its width is `actionsColWidth` (alerts and social media 216, incidents 176).
- The `<th>` and `<td>` are `sticky right-0`, so the actions stay at the right edge of the card while the columns scroll.
- A sticky cell needs an opaque background. The `<td>` repeats the row colors: white or `gray-800`, and the teal hover or open color. In dark mode the teal is the opaque mix `#333e4b` (teal-10 at 10% over gray-800).
- The group is a block `flex justify-end`. If the buttons are wider than the column, they overflow to the left and the caret stays at the right edge.

## Reports (alerts) table

- Columns: `src/pages/Reports/TableView/reportColumns.tsx` (`buildReportColumns()`),
  consumed by `ReportsTable.tsx`. Row type `Report`.
- The **ASN / Network / Geo Scope** column was added by **repurposing the existing,
  redundant "Source" column** (net-zero column count). Values are derived per report
  by `reportNetwork()` in `src/components/SocialMediaPost/reportParser.ts` from
  `report.asn` + `report.metadata.rawAPIResponse.entityName/entityScope`. A single
  report has one ASN / one scope, so the cell is a short stacked ASN / network /
  scope; `id: "source"`, `minWidth: 325`.
- Columns (display order, `minWidth`): `platform` (100), `status` (170), `date` (200),
  `source`/ASN (325), `incident` (200, the `grow` column), `signal` (120), `triage` (130).
- The **Signal** tag (`SignalCell`) is sized to match the row text (`text-xs`, was the
  larger `text-sm`) with `px-1.5 py-0.5` padding, and is `whitespace-nowrap` so a label
  like "Active Probing" stays on one line rather than wrapping. Scoped to the alerts
  `SignalCell` — the shared `SIGNAL_BADGE_BASE` (social posts / IODA events) is
  unchanged.

## Incidents table

- `src/pages/incidents/TableView/IncidentsTable.tsx`. Row type is **`Group`**
  ("incident" is only the UI label). Columns (display order, `minWidth`): `idnum` (75),
  `title` (300, no `grow`, long titles wrap), `date` (275), `asn` (160, the `grow`
  column), `status` (240), `coverage` = "DPC / IPC" (125), `alertsReport` = "# Of
  Reports" (100), `assignedTo` (140).
- The **date** cell is a labeled two-block layout: an uppercase grey **START:** block
  (date on one line, time + timezone on the next) above an **END:** block, via
  `useFormatters()` (`formatDate` / `formatTime` / `formatTimeZone`) so it honors the
  user's date-order / clock / timezone prefs. **DPC / IPC** were merged into one column
  that stacks a labeled `DPC:` and `IPC:` percentage (`coveragePercent`); the bordered
  `CoverageBadge` pill is no longer used in the table cell (still used in the expanded
  detail). "# Of Reports" is labeled *reports* (not *alerts*) because the count spans
  alerts **and** social-media posts.
- ASN data lives **directly on the Group**: `impactedAsns?: string[]` and
  `impactedGeoScopes?: string[]` (`src/api/groups/types.ts`), also editable via
  `GroupEditableData`. Per-ASN metadata (org name, coverage) is _not_ on the Group —
  it is fetched via `getAsnsByIds` (POST `/api/asn/bulk`, `src/api/asn/`).
- **ASN(s) column** (`id: "asn"`, header **"ASN(s)"**, **before** `status`,
  `grow: true`) — the incidents-table counterpart to the Reports
  ASN column. Renders **only** `AsnChips` over `Group.impactedAsns` (the geo-scope line
  was dropped — this column is now ASNs only). It's the table's `grow` column, so it
  absorbs leftover width and the chips get more room than the 160px minimum. `impactedAsns`
  lives directly on the incident, so it works on every row with no fetch.
- `AsnChips` (`.../TableView/AsnChips.tsx`) renders a **2-column grid** of teal ASN
  chips (`grid-cols-2`, `w-fit`) showing up to **9** (`max={9}`) with a `+N` overflow
  chip for the rest (`—` when empty) — purpose-built for the multi-ASN incident case (an
  incident spans many ASNs, unlike a single report).
- **Expanded row** shows incident metadata + `ImpactedAsnTable` (a sortable table
  that fetches ASN org/coverage), and below them the incident's **reports list** via
  the local `IncidentAlertsList` component. `IncidentAlertsList` calls
  `getGroupReports({ groupId })` and renders each report with `GroupReportListItem` →
  `SocialMediaListItem` — the same rendering (and same `["groups","reports",
{groupId}]` query key, so the same cache) as the incident **detail page**
  (`src/pages/incidents/Incident/index.tsx`). Because `expandedContent` only mounts
  when a row is expanded, the fetch fires **lazily per incident** on expand (no
  fan-out). It's read-only here — rows pass **`hideCheckbox`** (a new
  `MultiSelectListItem`/`GroupReportListItem` prop) so no select checkbox renders and
  the reserved left gutter is dropped; report management stays on the detail page.
- Incidents page shell: `src/pages/incidents/index.tsx` — list/table toggle
  (`?view=`), `getGroups`, `groups:update` socket refetch, compare mode.

## Social media posts table

- Route `/mediaposts` renders `AllReportsList alerts={false}`. It now has the same list/table toggle as alerts. The compare toolbar stays alerts-only.
- `src/pages/Reports/reportsView.ts` holds the shared view logic: `getReportsView(alerts, urlView)` and `viewStorageKey(alerts)`. `?view=` wins, then the remembered choice (`alerts:view` or `mediaposts:view` in `localStorage`), then the list. `Reports/index.tsx` and `AllReportsList.tsx` both use it.
- `ReportsTable` takes `alerts`. With `alerts={false}` it does not load the alert filter options (`getAlertFilterOptions`).
- `buildReportColumns({ alerts })` (`reportColumns.tsx`) defines all columns once and returns them in the order for the surface (`ALERT_COLUMNS` or `SOCIAL_COLUMNS`). The platform filter uses `ALERT_MEDIA_OPTIONS` or `SOCIAL_MEDIA_OPTIONS`.
- Columns (display order, `minWidth`): `platform` (100), `author` (160), `content` (360, the `grow` column), `date` (200), `status` (170), `triage` (130), `incident` (200), `tags` (180).
  - `author`: `renderAuthor()` from `src/components/SocialMediaListItem/index.tsx`.
  - `content`: `report.content` clamped to 2 lines, plus an image count from `renderImage()` (same file).
  - `tags`: `TagBadge` for each `smtcTags` id, from the shared `["tags"]` query. No header filter; the filters bar has a tags filter.
- Row actions (add to incident, read, ignore, investigate) and the expanded detail (`ReportDetail compact`) are the same as alerts.

## Status

Current model (2026-12-02, plan `docs/claude/plans/tables-scroll-width-social.md`):

- [x] The table card scrolls in both directions. The page never scrolls sideways.
- [x] Columns do not collapse. The "More Info" panel and `collapsePriority`, `noSpillover`, `spilloverLabel` are removed.
- [x] The header sticks to the top of the card. The card fills the visible page below the filters bar.
- [x] The actions column stays at the right edge. The expanded detail stays in view.
- [x] Page width cap is 1920px (was `max-w-screen-2xl`, 1536px).
- [x] Social media posts have a table view.
- [ ] Visual updates: planned for a later pass.

History:

- The first model (2026-09) never scrolled. Columns collapsed into "More Info" as the table got narrow, and all widths shrank on a phone. The maintainer replaced it with the scroll model above.
- Actions and caret are one trailing column. Rows are not striped.

Deviations from the literal spec below, agreed with the maintainer:

- **Incidents ASN column**: renamed "ASN(s)", moved to the left of status, made the `grow` column, and reduced to ASNs only.
- **Date / DPC-IPC / count**: date is a labeled START/END block, DPC and IPC are one "DPC / IPC" column, and the count column is "# Of Reports".

The original spec is preserved below for reference. Its "never scroll" and collapse-order rules are replaced by the scroll model.

## Spec (2026-09, partly replaced)

- tables should never require horizontal scrolling, the columns should collapse into "more info" (replaced: the card now scrolls)
- each column will have a set minimum width

### alerts table

- order of columns:
  1. platform
  2. status
  3. date
  4. ASN / Network / Geo Scope
  5. Incident
  6. signal
  7. Other button group

- order of columns that collapse. from 1 being the last thing to collapse to z being the first thing to collapse as the table width gets smaller:
  1. platform
  2. date
  3. ASN / Network / Geo Scope
  4. Other button group
  5. Incident
  6. status
  7. signal

- ensure it includes:
  1. platform with a minimum column width of 140 px
  2. status with a minimum column width of 140 px
  3. date with a minimum column width of 200 px
  4. ASN / Network / Geo Scope with a minimum column width of 200 px
  5. Incident with a minimum column width of 200 px
  6. signal with a minimum column width of 175 px
  7. Other button group with a minimum column width of 175 px

- other fixes:
  - [x] rearrange the order of the tagging for the alert buttons, make add to incident the far left button so the rest of the buttons still align when scrolling — Add-to-incident is now the left-most action button (`ReportRowActions` in `ReportsTable.tsx`); the always-present read/ignore/investigate buttons stay right-aligned via `justify-end`.
  - [x] platform column can take up less space than it's alloted (prob closer to 100px) — platform `minWidth` is now 100.
  - [x] asn / network / geoscope should remain - let date disspear before that — ASN `collapsePriority` 5, date 4, so date collapses first.

### incidents table

- order of columns
  1. ID #
  2. Incident title
  3. date
  4. status
  5. DPC
  6. IPC
  7. number of alerts
  8. Assigned to
  9. Other button group

- order of columns that collapse. from 1 being the last thing to collapse to z being the first thing to collapse as the table width gets smaller:
  1. ID #
  2. Incident title
  3. Other button group
  4. date
  5. status
  6. DPC
  7. IPC
  8. number of alerts
  9. Assigned to

- ensure it includes:
  1. ID # with a minimum column width of 100 px
  2. Incident title with a minimum column width of 300 px
  3. date with a minimum column width of 220 px
  4. status with a minimum column width of 240 px
  5. DPC with a minimum column width of 100 px
  6. IPC with a minimum column width of 100 px
  7. number of alerts minimum column width of 100 px
  8. Assigned to minimum column width of 140 px
  9. Other button group with a minimum column width of 175 px

- other fixes:
  - [x] make the other button groups (open external, edit, delete) look and feel more like the alerts other buttons (read/unread, investigate, ignore) — restyled to use the shared `AggieButton` (bordered/rounded/padded, `flex justify-end`) with the same `btnSize`/`btnPadding` as `ReportRowActions`: edit `light:green`, delete `light:rose`, open-external a `Link` styled to match. See `IncidentsTable.tsx` `rowActions`.
  - [x] do something with the status column of incidents, i don't think we really need color there? or the color should mean something more specific — the table now renders a **neutral pill** (no status color); `IncidentOverallStatus` gained a `colorless` prop. The color was dropped rather than made meaningful (the old backgrounds collided — green = Published & Confirmed, red = both failure states, amber = both in-progress). The incidents **list view** keeps the colored badge.
  - asn/geo scope column should remain with the title, let status collapse first and then date
  - [x] make ID column smaller -> that can prob be 75 px — `idnum` `minWidth` is now 75.
  - TBD: need to do something major with the asn/geo scope for incidents, this is not readable

## other fixes

- [x] the edges of the table on both alerts and incidents are cut off (should be round? not certain) fix that — fixed: the wrapper card is `rounded-lg` with `overflow-clip`, which clips the sticky header cells' square backgrounds to the radius without breaking the sticky header (see "Anchoring").
