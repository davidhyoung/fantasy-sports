# Handoff — Fantasy Sports

_Last updated: 2026-12-22_

> **STATUS:** Current focus is the **native leagues** initiative (dynasty-first,
> keeper/redraft to follow) — Phases 0–4 done for dynasty & redraft, keeper stubbed
> (501). Full blow-by-blow status lives in
> [`.claude/plans/native-leagues.md`](../.claude/plans/native-leagues.md#status-2026-08-20)
> — this file exists so "what's the current focus" doesn't require checking four
> separate plan docs.

## Why this file exists

`CLAUDE.md` has the rules and says where to look; `docs/reference/` is the stable
architecture reference (routes, handler map, patterns). They shouldn't have to double as a status log. `PLAN.md` is the frozen original design
doc (1 commit, unmaintained since). `.claude/plans/*.md` are per-initiative logs,
each with its own detail level and update cadence. This file is the one place to
check what's actually in flight right now, and where to look for the detail.

## Active initiatives

| Plan | Status |
|---|---|
| [`native-leagues.md`](../.claude/plans/native-leagues.md) | **In progress, most active.** Dynasty auction w/ contracts: Phases 0–4 done (league creation, rosters/contracts, draft picks/trades, season rollover). Not started: native rankings (`analysis.go`), native player search, native keeper-format rollover, real draft order. |
| [`yahoo-decoupling.md`](../.claude/plans/yahoo-decoupling.md) | **Shipped.** Rankings/projections no longer depend on Yahoo as a stats source (`services/nflstats`, canonical stat-ID scoring, public `/api/rankings`). |
| [`design-system-migration.md`](../.claude/plans/design-system-migration.md) | **Mid-flight, stale status marker (last stamped 2026-08-09).** Phases 1, 2, 3a–3b implemented; 3c/3e blocked on open decisions, 3d blocked on Phase 4 data, Phase 4 not started. Verify against the plan file before assuming this hasn't moved since. |
| [`steady-drifting-horizon.md`](../.claude/plans/steady-drifting-horizon.md) | Player Grades (real-life value, separate from fantasy value) — `grades.go`/`grades.tsx` exist per `CLAUDE.md`'s architecture section; check the plan file for remaining phases if picking this back up. |

## Next steps

Per `native-leagues.md`'s own "Not started" list: native rankings for native
leagues (`analysis.go` doesn't support them yet — category-metadata shape doesn't
map onto the narrower native scoring vocabulary), native player search
(`league_players.go` has no equivalent to Yahoo's search), native keeper-format
rollover (currently 501), and real draft order/`overall_pick` (no standings exist
for native leagues yet).

## Keeping this current

Update the STATUS line and the initiatives table when a plan file's own status
changes, rather than duplicating its detail here — this file should stay short
enough to read in under a minute.


## 2026-10-14 — NBA auction values moved to DARKO

- New `nba_darko_projections` table (migration 000040), `-import-darko` importer
  (`cmd/project-nba/darko.go`), and `GetNBADraftValues` rewritten to read it. 301 players
  imported for season 2026, all matched to `espn_id`. Details: `docs/stats/nba-auction-values.md`.
- Snapshot is stale (DARKO dataset as of 2026-06-03) and was cut to players projected ≥10 mpg;
  re-pull before the draft. The minutes blend/caps and pace clamp are untested judgment calls.
- Both sources kept: `?source=comps` on `draft-values-nba` prices from the old pipeline.
- Not touched: the old comp-based `nba_projections` pipeline (player detail, `/api/nba/rankings`,
  consensus diff still use it), the frontend (new `minutes` field on draft-value players is unused).
- Next: backtest the minutes/pace guards, decide whether to retire `nba_projections`, wire the
  snapshot pull into a repeatable script.

### Addendum — DARKO comps + DPM trend in NBA player detail panel
- Migration 000041 adds `comps`/`trend` JSONB to `nba_darko_projections`; `-import-darko-extras`
  loads them (all 301 players; trend = season-end DPM, last ≤8 seasons; comps = DARKO's 5 nearest
  historical player-seasons). `GET /api/nba/players/{espnId}` now returns `darko`; `DarkoSection`
  in `NBAPlayerDetailPanel.tsx` renders it above Historical Comparisons.
- Also this session: `useTableSort` fixed (one click = one direction, second click toggles), and
  the NBA auction board's expanded rows show DARKO per-game stats + z-scores.
- **Deployed.** Checked on the live site 2026-12-22: the player endpoint returns `darko` with comps
  and trend, so production has migration 000041 and the extras import.

## 2026-10-16 — Rookies and smoother prices on the NBA auction board
- Rookies: DARKO publishes no row until a player's first game, so the 2026 class was unpriced.
  `nba_rookie_projections` (migration 000042) + `-import-rookies` add 15 of them from a published
  outlook (`cmd/project-nba/testdata/rookies/`), with the categories it doesn't publish estimated.
- Prices: replacement level now counts bench and IR spots, so values taper through the bench
  instead of dropping to $1 after the starters. Details for both: `docs/stats/nba-auction-values.md`.
- Picks 16-60 are unpriced (no source). A rookie switches to DARKO once DARKO has a row for them.
- **Production needs migration 000042 + `-import-rookies` BEFORE this merges**, or the board's
  API returns an error. Exact steps are in the pull request for issue #4.
