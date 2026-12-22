# Frontend reference

_Current state only. Moved from `CLAUDE.md` on 2026-12-22, wording unchanged, so "above" and
"below" may point to a section that now lives in another file in this folder._

## Layout

- `src/api/client.ts` — all typed API functions + TypeScript interfaces
- `src/api/queryKeys.ts` — all TanStack Query cache keys
- `src/lib/queryClient.ts` — QueryClient config (staleTime: 30s, retry: 1)
- `src/lib/utils.ts` — cn() utility, zScoreIndicator, zScoreColor, contract-label formatting
- `src/lib/grades.ts` — shared grade display utilities
- `src/lib/constants.ts` — CURRENT_SEASON (2025), PROJECTION_SEASON (2026)
- `src/pages/` — pages by route; complex pages split into subdirectories:
  - `Home.tsx` — Leagues home: hero + your-leagues list (format badge, Yahoo sync-status tag) + "Player Outlooks" signal cards
  - `league-detail/` — `index.tsx` + tabs: `MyTeamTab` (Yahoo only), `StandingsTab`/`NativeStandingsTab`, `NativeRosterTab` (native leagues' single combined "my team"/"every team" page, second tab), `ScoreboardTab`/`NativeScoreboardTab`, `PlayersTab`/`NativePlayersTab`, `DraftSection` (wraps `DraftTab`/`KeepersTab` or `NativeDraftPicksTab` sub-sections), `NativeFreeAgencyTab` (native only), `MessagesTab` (native only, discussion board). `components/`: `PlayerAssignForm`, `TradeBuilder`, `NativeRosterTable`, `NativeTeamOverview`, `EditContractForm`, `FAOfferForm`, `DraftSettingsPanel`, `ActivityRail`, `PostCard`/`PostComposer`/`PollBar`/`ThreadDetailView`, `L4Sparkline`. `lib/nativeSlots.ts` (slot vocabulary + eligibility table). Yahoo-only team pages resolve through `TeamDetailRouter.tsx`, which redirects a native team into its league's Roster tab instead.
  - `team-detail/`, `matchup-detail/` — Yahoo-only detail pages (`TeamPanel`/`RosterTable`/`MatchupCard`, `CategoryTotalsTable`/`TeamRosterTable`)
  - `player-detail/` — `PlayerDetailBody.tsx` (metadata, grade card, YoY stats, projection w/ PPR/Half/Standard toggle, comps, contract card when reached via `?league=`) + `index.tsx` (route) + `PlayerDetailPanel.tsx` (same body as a `SidePanel`/`MobileSheet`, opened in place from a table row)
  - `statistics/` — `/statistics` (Projections/Grades view toggle via `?view=`); absorbed the former standalone `/rankings` and `/projections` pages
  - `draft-prep/` — `/draft-prep`: a Board/Tiers layout toggle over `DraftBoardTable` (sortable table) or `TiersView` (players bucketed by position then tier, both shared read-only by league-detail's Draft tab) + a dockable side panel (`TeamPanel`) with two buckets — Settings (`DraftSettingsPanel`) and Plan (`TargetList` or the team-builder)
  - `divergences/` — `/divergences`: full consensus-divergence table (linked from Home, not in main nav)
  - `wiki/` — `/wiki`: static stat-engine reference page, content mirrors `docs/*.md`
- `src/components/ui/` — shadcn/ui components (badge, button, input, table, tabs) + table-helpers (SortableHead, PlayerCell, TeamAvatar, ClickableRow, ZScoreCell, HeaderRow) + hand-rolled zero-animation primitives with no Radix dependency: `mobile-sheet.tsx`, `dialog.tsx`, `side-panel.tsx`, `responsive-dialog.tsx` (mounts both Dialog and MobileSheet, call sites don't branch on breakpoint)
- `src/App.tsx` — router + nav + auth check; `src/main.tsx` — React root
- Vite proxies `/api` and `/auth` → `http://localhost:8080` in dev
- HTTPS via `vite-plugin-basic-ssl` (required for Yahoo OAuth)

## Patterns

- **Design system:** frontend follows `~/Downloads/design_handoff_fantasy_sports_app` — warm near-black neutrals, **one** coral-pink accent for all positive/primary meaning, cool blue for negative/secondary, purple **reserved strictly for projected/future data** (never actual results). Three fonts, one job each: `font-display` (Space Grotesk) headings/nav/buttons/table labels, `font-sans` (Inter) body, `font-mono` (IBM Plex Mono) every number. No gradients, shadows, transitions, animations (loading spinners excepted), emoji, or icon set in table headers — direction is a typographic glyph (▲ ▼ — ↑ →). Tokens live in `src/index.css` as HSL triplets via `hsl(var(--x))`; **never** raw Tailwind palette classes. Dark is the designed theme; light is a derived inversion. Migration plan: `.claude/plans/design-system-migration.md`
- **Player detail:** `GET /api/nfl/players/{gsisId}` returns metadata + YoY stats + projection + `notes`. Every list-shaped endpoint that returns `gsis_id` batch-attaches notes via the shared `loadNotesForPlayers` helper. The notes button (`PlayerCell`, `table-helpers.tsx`) highlights when a note is "new" (`reported_date`/`created_at` within 3 days). **Scope cut:** desktop `PlayerCell` only — `MobileStatCard` doesn't show notes yet. `/players/:gsisId` (the full-page route) still exists for direct links, but every in-app player click app-wide opens `PlayerDetailPanel` in place instead of navigating there — a right-docked `SidePanel` on desktop, a `MobileSheet` below `md`, both rendering the same `PlayerDetailBody`. Every screen that lists players (`PlayerCell`/`MobileStatCard` rows, and the draft-prep family's own name buttons) owns a local `viewingPlayer` state (`useState<string | null>`) and an `onPlayerClick`/`onClick` callback wired to `PlayerCell`'s or `MobileStatCard`'s `onClick` prop (never their `href`), same convention `NativeRosterTable`/`NativeTeamOverview` established first. Pages with a league in scope (`PlayersTab`, `NativePlayersTab`, `MessagesTab`+`ThreadDetailView`, `draft-prep/index.tsx`, `league-detail/DraftTab.tsx`) pass `leagueId` through to the panel so its contract card/Edit-Drop-Trade footer can resolve; standalone pages (Home, Statistics, Projections, Divergences, matchup/team-detail rosters) omit it and just get the read-only body.
- **Draft tab:** `DraftSection.tsx` groups Draft Values (NFL only) and Keepers under `?sub=`. Draft Values (`GET /api/leagues/{id}/draft-values`) reads whatever settings were saved on `/draft-prep` but can't edit them. Target season is `league.season + 1` clamped to `PROJECTION_SEASON`.
- **My Team tab** (Yahoo only): league page's first tab, rendered only when the signed-in user owns a team in that league; reuses `team-detail`'s `TeamPanel`. `/leagues/{id}/my-team` redirects to the tab.
