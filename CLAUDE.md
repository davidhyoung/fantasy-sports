# CLAUDE.md

This file provides guidance to Claude Code when working with this repository.

## Project Overview

Full-stack fantasy sports web app (multi-sport: NFL, NBA). Go backend + React/Vite/TypeScript frontend + PostgreSQL. Users authenticate via Yahoo OAuth, sync their Yahoo fantasy leagues, and view live rosters, scoreboards, standings, and matchup details. Also supports fully **native** (non-Yahoo) leagues — see `docs/reference/native-leagues.md`.

## Where to look

Read [`docs/HANDOFF.md`](docs/HANDOFF.md) for what's in flight. Then read only the
reference file for the part you're changing:

| Working on | Read |
|---|---|
| Go handlers, services, Yahoo client, mock mode | [`docs/reference/backend.md`](docs/reference/backend.md) |
| React pages, components, design system, player detail | [`docs/reference/frontend.md`](docs/reference/frontend.md) |
| Any route, page or API | [`docs/reference/routes.md`](docs/reference/routes.md) |
| Draft Prep, auction pricing, tiers, my value | [`docs/reference/draft-prep.md`](docs/reference/draft-prep.md) |
| Imports, projections, grades, backtests | [`docs/reference/data-pipelines.md`](docs/reference/data-pipelines.md) |
| Native leagues, NBA keepers, NBA auction values | [`docs/reference/native-leagues.md`](docs/reference/native-leagues.md) |

The algorithms are explained in `docs/*.md` and `docs/stats/`. Plans and build history
are in `.claude/plans/`.

## Keeping docs current

- When you add or change routes, handlers, pages or schema, update the matching
  reference file and `memory/project_fantasy_sports.md`.
- Keep this file under about 150 lines: only what every session needs. Detail goes in
  `docs/reference/`, which describes the current state only. History belongs in git
  log, `docs/HANDOFF.md` or `.claude/plans/`.

## Architecture

```
backend/   Go API server (Chi router, pgx/pgxpool, golang-migrate, gorilla/sessions, Yahoo OAuth2)
frontend/  React 18 + Vite 5 + TypeScript + Tailwind CSS + shadcn/ui + TanStack Query v5
```

## Deploys

**Every push to `main` deploys**: the backend to Railway, the frontend to Vercel, and
GitHub Pages. If a change adds a migration or needs an import, check `docs/HANDOFF.md`
for what production needs first.

## Commands

### Backend (`cd backend`)

```bash
make run           # go run ./cmd/api
make build         # go build -o bin/api ./cmd/api
make test          # go test ./...
make migrate-up    # run migrations up (requires DATABASE_URL env)
make migrate-down  # roll back one migration
make generate      # sqlc generate (regenerates internal/db/queries/)
```

Imports, projections and backtests: `docs/reference/data-pipelines.md`.

Run a single test:
```bash
go test ./internal/handlers/... -run TestHealthHandler
```

### Frontend (`cd frontend`)

Yarn 4.12.0 is committed in `frontend/.yarn/releases/` and `.yarnrc.yml` points at it.
Any `yarn` on your PATH hands over to it, so you need one only as a launcher:

```bash
npm install -g yarn        # once per machine, if `yarn` isn't found (Yarn 1 is fine)
yarn --version             # in frontend/: must print 4.12.0
yarn install --immutable   # install exactly what yarn.lock says
```

Can't install globally? Use `node .yarn/releases/yarn-4.12.0.cjs` in place of `yarn`.
Needs Node 20.9 or newer. Don't add `packageManager` to `package.json`: Yarn 1 without
Corepack (GitHub's runner) may refuse to run.

```bash
yarn dev           # Vite dev server on :5173 (proxies /api and /auth to :8080)
yarn build         # tsc + vite build → dist/
yarn lint          # eslint; must end with 0 errors (warnings are known)
```

### Full stack (Docker)

```bash
cp .env.example .env
docker compose up          # starts db + backend + frontend
docker compose up db       # just PostgreSQL on :5432
```

## Environment

Copy `.env.example` → `.env`. Required:
- `DATABASE_URL` — e.g. `postgres://fantasy:fantasy@localhost:5432/fantasy_sports`
- `PORT` — defaults to `8080`
- `YAHOO_CLIENT_ID`, `YAHOO_CLIENT_SECRET`, `YAHOO_REDIRECT_URL`
- `SESSION_SECRET` — random 32+ char string

Optional:
- `LIVE_STATS_POLL=1` — start the ESPN live-stats poller (`internal/services/espnlive`). Off by default; safe to enable in production (unlike the entry below) since it's the flag that actually turns on the near-live scoreboard preview for native leagues. See "Live score preview" in `docs/reference/native-leagues.md`.

Optional (development only):
- `YAHOO_MOCK=1` — serve synthetic Yahoo data instead of calling the real API, and expose `/auth/mock-login` (a session with no authentication). See "Mock Yahoo mode" in `docs/reference/backend.md`. **Never set in a deployed environment.**

## Rules

- **SQL:** raw pgx queries inside the handler methods. Don't add sqlc, an ORM or a
  separate query layer. `sqlc.yaml` exists but is unused.
- **Handlers:** methods on `*Handler`. In protected routes the current user is
  `r.Context().Value(models.UserContextKey)`.
- **Yahoo's API has rejected this app since about March 2026.** Use `YAHOO_MOCK=1` in
  development. Yahoo supplies fantasy context (ownership, scoring, slots), not NFL stats.
- **Native NFL and native NBA are parallel code paths on purpose.** NBA uses category
  scoring and different player IDs. Don't merge them.
- **Scope cuts are deliberate.** Check the list in `docs/reference/native-leagues.md`
  before "fixing" something missing: playoffs, automatic official scoring, native
  keeper rollover.
- **Official scoring is a manual commissioner action.** The live ESPN preview never
  writes to `nfl_player_stats` or `league_matchups`.
- **Salary cap blocks additions only**, never existing obligations.
- **Stat columns are dynamic.** Don't hardcode stat IDs in the frontend.
- **Moving a player on the draft board never overwrites a value the user typed**
  (`my_value_source = 'user'`), and rank or tier and value are saved in one `setFields` call.
- **Projection changes** stay only if they beat the current settings on held-out seasons.
- **Design:** one coral accent; purple only for projected data; no gradients, shadows,
  animations or emoji; tokens from `src/index.css`, never raw Tailwind palette classes.
- **New resource checklist:** model → migration → handler → route → yahoo method (if needed) → TS interface → API function → query key → page → **update the reference docs**
