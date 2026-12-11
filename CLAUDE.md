# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Aggie is a web application for tracking groups around real-time events (elections, disasters) by aggregating items ("reports") from social media and feed sources (Twitter, Facebook, TikTok, Instagram, TruthSocial, Mastodon, Telegram, Junkipedia, RSS, IODA, Cloudflare). Reports can be triaged as relevant/irrelevant and grouped into "incidents"/"groups" for follow-up. Roles: admin, manager, monitor, viewer.

Node `^22.14.0` (use `fnm install` then `fnm use`; pinned in `.nvmrc`). MongoDB `>= 7.0.0`. Mongoose is pinned to `^5.9.16` — schemas use callback-style APIs and `useCreateIndex`. Do not assume Mongoose 6+/7+ idioms.

## Commands

- `npm run dev` — runs frontend (`react-scripts` on `:8000`) and backend (nodemon on `:3000`) split-pane via stmux. Use `npm run dev:frontend` / `npm run dev:backend` to run them in separate shells.
- `npm run build` — production React build (`CI=false`, so warnings don't fail the build).
- `npm start` — production: runs `node app.js` with `ENVIRONMENT=production`. Expects the React build to already exist; in production the API process serves `/build`.
- `node install.js` — runs automatically as `postinstall`. Ensures Report indexes and creates an `admin` user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` if none exists.
- Tests: see Testing below.
- Dev URL: `https://localhost:8000` (the backend defaults to HTTPS if `backend/config/key.pem` and `cert.pem` exist, otherwise HTTP). The frontend dev server proxies `/api`, `/login`, `/logout`, `/session`, `/socket` to `http://127.0.0.1:3000` via `src/setupProxy.js`.
- Branching:
  1. Cut feature branches from `development`.
  2. Open PRs against `development`. Integrate and test there first.
  3. When everything works on `development`, merge `development` into `staging`. Then promote `staging` to production. Production is built from `staging`.
  - `development` and `staging` stay 1:1.
  - Do not push directly to `development` or `staging`.
  - `develop` is a stale branch. Do not use it.

## Testing

Three test types exist. Unit tests need no database or server.

| Type | Command | What it tests | Needs |
|------|---------|---------------|-------|
| Backend unit | `npm test` | Every `backend/**/*.test.js`, with the built-in `node --test` runner | Nothing |
| Frontend component | `npm run test:frontend` | Every `src/**/*.test.*`, with Jest from `react-scripts` (jsdom) | Nothing |
| Access-control smoke | `npm run smoke:access:seed`, then `smoke:access:matrix` and `smoke:access:screens`, then `smoke:access:cleanup` | Per-role API pass/fail grid, and per-role screenshots of each page | Local database and both dev servers |

`npm run test:ooni` runs only the OONI subset of the backend unit tests.

Which test to add:

- **Backend logic** (controllers, query builders, fetching, hooks): add a backend unit test next to the file (`<name>.test.js`).
- **Frontend behavior** (filters, forms, URL state, what a component shows): add a component test next to the component (`<Name>.test.tsx`).
- **Role or permission changes**: update the smoke fixtures or matrix. See `docs/claude/runbooks/access-control-smoke-tests.md`.

Frontend component test rules:

- Import the Jest globals from `@jest/globals`. The project has no `@types/jest`.
- Render with `ReactDOM.render` and `act`. The project has no `@testing-library`.
- Mock the `src/api/*` modules with `jest.mock`. Seed the `QueryClient` cache with `setQueryData` when the first render needs query data.
- Wrap components that use URL params in `MemoryRouter`.
- If Jest fails with "Cannot use import statement outside a module", add that package to `jest.transformIgnorePatterns` in `package.json`.
- Example: `src/pages/Reports/components/ReportsFilters.test.tsx`.

Smoke tests: **agents run these, or start dev servers for them, only when the developer asks.** If the developer does not ask, give them the exact commands to run, then read the output they paste back. When the developer asks an agent to run them:

- Before you seed, make sure `.env` points at a local database and `ADMIN_PARTY=false`.
- Run the backend with `ENVIRONMENT=development node app.js`, not nodemon. The matrix writes `scratchpad/*.json`, nodemon restarts on it, and the KPI checks then fail with `UND_ERR_SOCKET`.
- When done, stop the servers you started, run `npm run smoke:access:cleanup`, and switch back to the developer's branch.

## Required env (`.env`, copied from `.env.example`)

`DATABASE_URL`, `DATABASE_NAME`, `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_PARTY` (dev-only auth bypass), `SECRET`, `JWT_SESSION`, WebAuthn (`RP_ID`, `RP_NAME`, `ORIGIN`, `APP_BASE_PATH`, `MFA_REQUIRE_FOR_ENROLLED`), `ENCRYPTION_KEY` (AES-256), `API_REQUEST_TIMEOUT`, `API_FETCH_INTERVAL`, `SOCKET_FRONTEND_PORT` (default `37778`), `PUBLIC_URL`. Ask a maintainer for the shared dev `.env` and DB connection string.

## Project docs (`docs/claude/`)

Before gathering context or planning, check the matching `docs/claude/` subfolder. Browse the folder rather than relying on a fixed file list; new docs get added over time.

- **Understanding how something works** (a subsystem, data model, UI vocabulary, deployment): read the relevant files in `docs/claude/architecture/`.
- **Investigating or fixing a bug:** check `docs/claude/bugs/` first; the issue may already be written up with its root cause and a fix plan.
- **Planning new or novel work:** check `docs/claude/plans/` for prior plans on the same or nearby areas, and for decisions already made.

These docs can drift from the code. If something in a doc you read is wrong or out of date (it contradicts the code, names files or functions that no longer exist, or describes behavior that has changed), tell the user what is stale and ask whether to update the doc. Don't edit it silently, and don't just ignore it.

Write all prose in [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org/): short sentences (procedures 20 words max, descriptions 25 words max), one instruction per sentence, imperative mood for steps, active voice, one meaning per word, no idioms or phrasal verbs, and the same technical name for the same thing every time. Use lists and tables for steps and options. This applies to documentation (files in `docs/claude/`, READMEs and other repo `.md` docs), chat replies, PR descriptions, GitHub issues and commit messages.

## Architecture

The repo is **one Node project containing two largely separate apps** that share Mongoose models.

### Deeper architecture docs

Index of `docs/claude/architecture/` (see Project docs above). These cover the following areas in more depth than the summary below:

- `data-model-and-ui-terminology.md`: data model and the reports/incidents/groups UI vocabulary
- `alerts-incidents-tables.md`: alerts, incidents and social media posts tables (shared `DataTable`, scroll model)
- `api-configuration.md`: API configuration
- `sources-and-feeds.md`: the Sources and Feeds settings page (connections + feeds per provider, connection pill palette, Provider→Source terminology) and IODA / Cloudflare / OONI feed configuration
- `dashboard-triage-metrics.md`: dashboard triage-metrics card (Alerts & Social Media)
- `navbar.md`: top navigation bar responsive behavior
- `media-image-storage.md`: media/image storage
- `deployment-topology.md`: deployment topology

### Known bug workups

Open bugs that have been investigated are written up in `docs/claude/bugs/`. New workups go in that folder and get a line in this list.

- `incident-attachments-on-local-disk.md`: incident comment attachments are written to `public/uploads` instead of MongoDB, so they don't move with the database and are lost if the checkout folder is recreated
- `ooni-alerts-not-saved.md`: OONI alerts stopped saving after Oct 7 because the stored chart used domain names as keys, which MongoDB rejects, plus the related fetching weak points

### Multi-process backend

`app.js` forks two child processes via `backend/process-manager.js`:

- **API** (`backend/api.js`, process title `aggie-api`) — Express + Passport on port `3000`, serves REST under `/api/*`, hosts socket.io. In production it also serves the built React app from `/build`.
- **FETCH** (`backend/fetching.js`, process title `aggie-fetching`) — runs the `downstream` library to poll all sources.

`process-manager.js` re-spawns crashed children automatically and routes events between them via `child-process.js` + `event-proxy.js`. When you see `childProcess.setupEventProxy({ emitter, subclass, emitterModule })` in `backend/api.js`, it's hooking a Mongoose schema event in the _fetching_ process and forwarding it to a listener in the _api_ process. **Mongoose model events fire in whichever process saved the document; cross-process notification only works if a proxy is registered.**

### Fetching pipeline

`backend/fetching/` is built around a single shared `Downstream` instance (`downstream.js`):

1. `sourceToChannel.js` reads `Source` documents from Mongo, maps each `source.media` (`twitter`, `mastodon`, `telegramBot`, `telegramUser`, `junkipedia`, `rss`, `ioda`, `cloudflare`, ...) to a Channel class in `channels/`, and registers it with `downstream`. The map between `Source._id` and Channel ID lives in-memory in `sourceChannelJoin`.
2. Hooks in `fetching/hooks/` run on every fetched item: `postToReport` → `saveToDatabase` → (optionally) `tagReportsAI`, `findImages`. Hooks are registered with `downstream.use(...)` in `backend/fetching.js`.
3. Listeners in `fetching/listeners/` react to settings/source changes pushed from the API process so channels can be enabled/disabled/created/deleted at runtime without restarting.
4. `config.get().fetching` is the master on/off switch — channels are registered regardless, but `downstream.start` filters on `channel.enabled && fetching`.

When adding a new source type: add a Channel class in `channels/`, wire it into the `switch (media)` in `sourceToChannel.createChannel`, add UI in `src/pages/Settings/source/`, and update `backend/api/controllers/sourceController.js`.

### API layer

- Routes: `backend/api/routes/apiRoutes.js` is the aggregator mounted at `/api` (after `auth.authenticate()`). Each resource has a `*Routes.js` + matching `controllers/*Controller.js`.
- Auth: `backend/api/authentication.js` (passport-local + passport-jwt + WebAuthn via `@simplewebauthn/server`). Auth routes are mounted _before_ `/api` so login/logout don't require a token. `ADMIN_PARTY=true` short-circuits auth in development.
- Sockets: `backend/api/socket-handler.js` + `backend/api/sockets/` push live updates (new reports, source state, tag changes) to the frontend over socket.io. Mongoose schema event listeners are deferred 500ms after startup so cross-process proxies bind first.
- Models: `backend/models/` (Mongoose schemas). `report.js`, `source.js`, `group.js`, `user.js`, `credentials.js`, `tag.js`, plus auth-session models. Reports use full-text indexing — `install.js` calls `Report.ensureIndexes`.

### Frontend (`src/`)

React 17 SPA built with **`react-scripts` 5** (CRA). This locks us to React 17, TypeScript 4.5, Tailwind 3, headless-ui 1.7, and TanStack Query v4. **Don't use newer-version idioms** — when looking up docs, use the version-specific docs linked in `FRONTEND.md`.

Folder convention: **folders define scope; place files as close as possible to where they're used**. A hook used only in `pages/Reports/` belongs in `pages/Reports/`, not in the global `hooks/`.

Key directories:

- `src/api/<resource>/index.ts` — axios calls; `types.ts` — response/request types.
- `src/pages/` — file structure mirrors the router (see `AppRouter.tsx`).
- `src/components/` — only for components used in multiple pages.
- `src/objectTypes.d.ts`, `src/helpers.tsx` — **legacy**. New types/helpers go in scoped locations.

There is no shared API schema — frontend types are hand-written to match what the backend controllers return. Read the controller before changing a request.

When refactoring legacy code: keep the old file alongside (rename to `*_old` or `*_untyped`) rather than deleting, until it can be cleaned up during downtime.

### Real-time data flow

Frontend uses TanStack Query for REST and a socket.io connection (proxied through `/socket` in dev) for push updates. The socket connection is authenticated via the same session cookie (`passport.socketio`). When you change a Mongoose model that has socket listeners (Report, Source, Tag, Group), confirm both the in-process listener (`api.js`) and the cross-process proxy from fetching are still wired.

## Conventions worth knowing

- HTTPS by default on the backend if certs are present; otherwise HTTP. To run without certs locally, just don't create `backend/config/{key,cert}.pem`.
- Production deployments use PM2 (`npx pm2`); see `SCRIPTS.md` for the full Ubuntu setup runbook.
- The frontend build path is `/build` (served by the API in production), not `/dist`.
- `node_modules/downstream` is a local fork — don't assume the npm registry version matches.

## GitHub Issues

When the user gives requirements and asks for a GitHub issue, turn them into issue markdown using the convention below. The goal is consistency: same structure, same title style, every time.

- **Output** the issue as a single fenced ` ```markdown ` block in chat so it can be pasted directly into GitHub. Do **not** open the issue with `gh` unless the user explicitly asks.
- **Ask only if blocked.** If a required piece (e.g. the actual-vs-expected behavior of a bug) is missing and can't be inferred, ask; otherwise fill from the requirements and sensible defaults, and note any assumptions below the block.
- Follow the repo's writing rules: ASD-STE100 (see Project docs above); no em dashes; reference code with repo-relative paths like `backend/api/controllers/sourceController.js`; link related issues/PRs with `#123`. Do not force line breaks in markdown code; let prose wrap naturally.

**Title:** concise and imperative, prefixed with the type in brackets. Example: `[Bug] Report count drifts after incident merge`. Pick the prefix by what the issue is:

- `[Epic]`: a parent issue that groups related issues under one goal.
- `[Feature]`: substantial new user-facing capability.
- `[Task]`: small unit of product/feature work that changes what the app does, but isn't big enough to be a Feature and isn't fixing broken behavior.
- `[Bug]`: restoring intended behavior that is currently broken.
- `[Chore]`: maintenance with no user-facing behavior change (deps, config, tooling, refactors, docs, cleanup).
- `[Design]`: research and design for a feature or bug.

Quick test: does it change what the app does? Yes and large → Feature; yes and small → Task; no, it's upkeep → Chore; it's broken → Bug.

**Body template.** Include the sections that apply to the issue type (always Summary + Acceptance criteria; add Reproduction only for bugs). For an `[Epic]`, replace Acceptance criteria with a **Child issues** task-list linking its sub-issues (`- [ ] #123 ...`):

### Summary

One short paragraph: the problem or need, and the intended outcome. State _why_ this matters, not just _what_ to build.

### Acceptance criteria

A checklist of concrete, testable conditions that define "done":

- [ ] ...
- [ ] ...

### Technical notes / Context

Relevant files (repo-relative paths), architecture pointers (e.g. which `docs/claude/architecture/*.md` applies), constraints, and links to related issues/PRs. Omit if there's nothing useful to add.

### Reproduction _(bugs only)_

- **Steps:** 1. ... 2. ... 3. ...
- **Expected:** what should happen.
- **Actual:** what happens instead.
- **Environment:** branch, local vs staging/prod, browser/OS if relevant.
