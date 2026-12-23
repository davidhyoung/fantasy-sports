// --- Types ---

export interface User {
  id: number
  yahoo_guid: string
  display_name: string
  email?: string
  created_at: string
}

export interface League {
  id: number
  name: string
  sport: string
  season: string
  yahoo_key?: string
  logo_url?: string
  // "yahoo" (synced from a live Yahoo league) or "native" (no external league
  // at all — created and owned entirely in this app).
  source: 'yahoo' | 'native'
  format: 'redraft' | 'keeper' | 'dynasty'
  created_at: string
}

export interface LeagueSettings {
  league_id: number
  num_teams: number
  budget: number
  slots: Record<string, number>
  scoring: Record<string, number>
  taxi_slots: number
  ir_slots: number
  draft_rounds: number
  // How much of a taxi/IR player's salary counts against the hard cap
  // (0-1) — a stashed player isn't on the active competitive roster, so
  // their salary is discounted rather than exempted.
  taxi_cap_pct: number
  ir_cap_pct: number
  rookie_scale: RookieScale
}

// Prices a rookie contract off the league's own real auction-value board:
// pick 1.01 prices at top_pct, the draft class's last pick at bottom_pct,
// interpolated between them by draft slot. A zero/missing field means "use
// the backend default," not "explicitly zero." years_by_round is keyed by
// round number as a string, matching slots/scoring's convention.
export interface RookieScale {
  top_pct: number
  bottom_pct: number
  years_by_round: Record<string, number>
}

// One team's full cap position for one season — see GET .../teams/{id}/cap.
export interface CapBreakdown {
  season: number
  base_budget: number
  banked: number
  cap: number
  active_spend: number
  dead_money: number
  spend: number
  available: number
  roster_count: number
  roster_max: number
  taxi_cap_pct: number
  ir_cap_pct: number
}

export interface TeamCapResponse {
  league_id: number
  team_id: number
  breakdowns: CapBreakdown[]
}

export interface CreateLeagueRequest {
  name: string
  sport: string
  season: string
  format: 'redraft' | 'keeper' | 'dynasty'
  settings: {
    budget: number
    slots: Record<string, number>
    scoring: Record<string, number>
  }
  teams: { name: string }[]
}

export interface CreateLeagueResponse extends League {
  settings: LeagueSettings
  teams: Team[]
}

export interface Team {
  id: number
  league_id: number
  name: string
  yahoo_key?: string
  user_id?: number
  logo_url?: string
  is_commissioner?: boolean
}

export interface RosterStat {
  label: string
  value: string
  sort_order: string // "1" = higher is better, "0" = lower is better (e.g. TO)
}

export interface RosterPlayer {
  player_key: string
  player_id: string
  gsis_id?: string  // present when player can be resolved to an NFL player
  name: { full: string; first: string; last: string }
  team_abbr: string
  display_position: string
  selected_position: { position: string }
  image_url?: string
  stats?: RosterStat[]
  notes?: SituationalNote[]
}

export interface Player {
  id: number
  name: string
  sport: string
  position: string
  external_id?: string
}

// --- Generic fetch helper ---

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    // Every handler error is {"error": "message"} — surface it when present,
    // since messages like "settings.num_teams must match the number of teams"
    // are the whole point of a 400 here, not just a status code.
    const body = await res.json().catch(() => null)
    throw new Error(body?.error || `${res.status} ${res.statusText}`)
  }
  return res.json()
}

// --- Auth ---

// getMe calls GET /api/auth/me and returns the logged-in user.
// Throws a "401 Unauthorized" error when no valid session exists —
// callers should catch this and treat it as "not logged in".
export const getMe = () => request<User>('/auth/me')

// --- Sync ---

// sync calls POST /api/sync, which fetches the user's Yahoo leagues and upserts
// them into our database. Returns the list of synced leagues.
export const sync = () => request<League[]>('/sync', { method: 'POST' })

// --- Leagues ---

export const listLeagues = () => request<League[]>('/leagues')
export const getLeague = (id: number) => request<League>(`/leagues/${id}`)
// Creates a native league — no Yahoo league behind it. There is no way to
// create a Yahoo-backed league through this API; those arrive via POST /api/sync.
export const createLeague = (data: CreateLeagueRequest) =>
  request<CreateLeagueResponse>('/leagues', { method: 'POST', body: JSON.stringify(data) })

// --- Native league settings ---

export const getLeagueSettings = (leagueId: number) =>
  request<LeagueSettings>(`/leagues/${leagueId}/settings`)

export const updateLeagueSettings = (
  leagueId: number,
  settings: {
    num_teams: number; budget: number; slots: Record<string, number>; scoring: Record<string, number>
    taxi_slots: number; ir_slots: number; draft_rounds: number
    taxi_cap_pct?: number; ir_cap_pct?: number; rookie_scale?: RookieScale
  }
) =>
  request<LeagueSettings>(`/leagues/${leagueId}/settings`, { method: 'PUT', body: JSON.stringify(settings) })

// --- Cap ---

// getTeamCap returns a team's cap breakdown for the league's current season
// and `seasons` seasons after it (default 3 on the backend) — dead money
// from a cut and multi-year contract coverage already project forward
// correctly; only banked cap space (a later phase) doesn't yet.
export const getTeamCap = (leagueId: number, teamId: number, seasons?: number) =>
  request<TeamCapResponse>(`/leagues/${leagueId}/teams/${teamId}/cap${seasons ? `?seasons=${seasons}` : ''}`)

// --- Teams ---

export const listLeagueTeams = (leagueId: number) =>
  request<Team[]>(`/leagues/${leagueId}/teams`)
export const getTeam = (id: number) => request<Team>(`/teams/${id}`)
// Renames and/or claims/releases a native-league team as the caller's own —
// both fields optional and independent.
export const updateLeagueTeam = (leagueId: number, teamId: number, patch: { name?: string; claim?: boolean }) =>
  request<{ status: string }>(`/leagues/${leagueId}/teams/${teamId}`, { method: 'PUT', body: JSON.stringify(patch) })
// statType: 'week' (default/current), 'lastweek', 'season', 'today', or 'week:N' for a specific week number.
// 'week:N' is translated to ?week=N; all other values are passed as ?stat_type=<value>.
export const getTeamRoster = (id: number, statType?: string) => {
  let qs = ''
  if (statType) {
    if (statType.startsWith('week:')) {
      qs = `?week=${statType.slice(5)}`
    } else {
      qs = `?stat_type=${encodeURIComponent(statType)}`
    }
  }
  return request<RosterPlayer[]>(`/teams/${id}/roster${qs}`)
}

// --- Scoreboard & Standings ---

export interface MatchupTeam {
  team_key: string
  // Populated only for native leagues — lets native UI key off a real id
  // instead of reverse-engineering a fake team_key.
  team_id?: number
  name: string
  logo_url?: string
  points: string
  projected_points: string
}

export interface Matchup {
  week: number
  week_start: string
  week_end: string
  // 'in_progress' is native-only: a best-effort ESPN-derived live preview
  // (see backend nativeLivePoints) for a week that hasn't been officially
  // scored yet. projected_points holds that live estimate instead of the
  // season-projection one while this status is set.
  status: 'preevent' | 'in_progress' | 'postevent'
  is_playoffs: string
  teams: MatchupTeam[]
}

export interface Scoreboard {
  week: number
  matchups: Matchup[]
}

export interface Standing {
  team_key: string
  team_id?: number // native leagues only — see MatchupTeam.team_id
  name: string
  logo_url?: string
  rank: number
  playoff_seed: number
  wins: number
  losses: number
  ties: number
  percentage: string
  points_for: string
  points_against: string
  streak_type: string
  streak_value: number
  // Native leagues only — chronological "W"/"L"/"T" for the last up to 5
  // scored matchups, and whether this rank currently makes the postseason
  // (a size-based heuristic — see backend playoffCutoff, no real
  // playoff-teams setting exists yet).
  last5?: string[]
  makes_playoffs?: boolean
}

export const getLeagueScoreboard = (id: number, week?: number) =>
  request<Scoreboard>(`/leagues/${id}/scoreboard${week ? `?week=${week}` : ''}`)
export const getLeagueStandings = (id: number) =>
  request<Standing[]>(`/leagues/${id}/standings`)

// --- Native league schedule & scoring ---

export const generateLeagueSchedule = (leagueId: number, season?: number, weeks?: number) =>
  request<{ status: string; season: number; weeks: number; matchups: number }>(`/leagues/${leagueId}/schedule/generate`, {
    method: 'POST',
    body: JSON.stringify({ season, weeks }),
  })

export const scoreLeagueWeek = (leagueId: number, week: number, season?: number) => {
  const params = new URLSearchParams({ week: String(week) })
  if (season) params.set('season', String(season))
  return request<{ status: string; week: number; season: number; matchups: number }>(
    `/leagues/${leagueId}/scoreboard/score?${params.toString()}`,
    { method: 'POST' }
  )
}

// --- League Players (Yahoo search / available) ---

export interface LeaguePlayer {
  player_key: string
  name: string
  team_abbr: string
  position: string
  status: string
  ownership_type: string
  owned_percent: string
  image_url?: string
}

export const searchLeaguePlayers = (leagueId: number, query: string) =>
  request<LeaguePlayer[]>(`/leagues/${leagueId}/players?search=${encodeURIComponent(query)}`)

// statusFilter: 'A' = available (FA+W), 'FA' = free agents, 'W' = waivers, 'all' = everyone
export const getAvailablePlayers = (leagueId: number, position = '', start = 0, statusFilter = 'A') => {
  const params = new URLSearchParams()
  if (position) params.set('position', position)
  if (start > 0) params.set('start', String(start))
  if (statusFilter !== 'A') params.set('status', statusFilter)
  const qs = params.toString()
  return request<LeaguePlayer[]>(`/leagues/${leagueId}/players/available${qs ? `?${qs}` : ''}`)
}

// --- Native League Rosters ---
//
// Native leagues have no Yahoo league behind them, so `/players` and
// `/players/available` above (and `/rankings` below) don't work for them —
// those hit Yahoo. These are the native-league equivalents: roster state and
// the free-agent pool both live in this app's own DB.

// One projected season-total stat category, restricted server-side to
// whatever the league's own scoring actually weights nonzero — "relevant"
// meaning it impacts this league's scoring. `stat` is a canonical key
// (pass_yds, pass_td, ...) matching SCORING_STATS in useDraftSettings.ts.
export interface PlayerStat {
  stat: string
  value: number
}

// Which stat window a native league's roster/free-agent stats reflect —
// mirrors backend statView (league_rosters.go) exactly. 'week'/'season' are
// real results; 'rest'/'next4' are projections scaled to however many games
// are actually left. See useStatView (league-detail/hooks) for the shared
// UI state built on top of this.
export type StatView = 'week' | 'season' | 'rest' | 'next4'

export interface RosterEntry {
  gsis_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  team_id: number
  slot: string
  acquired_via: string
  acquired_at: string
  salary: number
  signed_season: number
  years_total: number | null
  years_used: number
  stats?: PlayerStat[]
  // Chronological (oldest first) real fantasy points for the trailing up to
  // 4 weeks with imported stats — powers the Players tab's "L4 wks" sparkline.
  trend?: number[]
  // The league's own scoring total for whichever StatView was requested —
  // moves with the view, unlike proj_fpts_ppr below.
  fpts: number | null
  // A fixed full-season straight-PPR projection, independent of StatView —
  // a stable reference figure. Not currently rendered anywhere (fpts is the
  // "Pts" column/card-face value); kept in case a future comparison wants it.
  proj_fpts_ppr: number | null
  notes?: SituationalNote[]
}

export interface FreeAgent {
  gsis_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  proj_fpts_ppr: number | null
  fpts: number | null
  stats?: PlayerStat[]
  trend?: number[]
  notes?: SituationalNote[]
}

function statViewParams(view: StatView, week?: number) {
  const params = new URLSearchParams()
  params.set('view', view)
  if (view === 'week' && week != null) params.set('week', String(week))
  return params
}

export const getLeagueRosters = (leagueId: number, view: StatView = 'season', week?: number) =>
  request<RosterEntry[]>(`/leagues/${leagueId}/rosters?${statViewParams(view, week).toString()}`)

export const assignLeagueRoster = (
  leagueId: number,
  data: { gsis_id: string; team_id: number; slot?: string; acquired_via: string; salary: number; years_total?: number | null }
) =>
  request<{ status: string }>(`/leagues/${leagueId}/rosters`, { method: 'POST', body: JSON.stringify(data) })

export const dropLeagueRoster = (leagueId: number, gsisId: string) =>
  request<{ status: string }>(`/leagues/${leagueId}/rosters/${encodeURIComponent(gsisId)}`, { method: 'DELETE' })

// Moves a rostered player to another team (a trade), a different slot,
// and/or edits contract terms. Only fields present in the patch are changed.
export const updateLeagueRoster = (
  leagueId: number,
  gsisId: string,
  patch: { team_id?: number; slot?: string; salary?: number; years_total?: number | null; clear_years_total?: boolean }
) =>
  request<{ status: string }>(`/leagues/${leagueId}/rosters/${encodeURIComponent(gsisId)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })

export const getLeagueFreeAgents = (
  leagueId: number, position = '', limit = 100, offset = 0, search = '',
  view: StatView = 'season', week?: number
) => {
  const params = statViewParams(view, week)
  if (position) params.set('position', position)
  params.set('limit', String(limit))
  if (offset > 0) params.set('offset', String(offset))
  if (search) params.set('search', search)
  return request<FreeAgent[]>(`/leagues/${leagueId}/free-agents?${params.toString()}`)
}

// --- Native NBA leagues ---
// Parallel to the native NFL stack above, not unified with it — a different
// player identity (espn_id, not gsis_id) and a category/roto scoring model
// instead of NFL's per-stat point weights. No contracts/cap/draft/FA yet
// (deferred — see .claude/plans). See league_rosters_nba.go/schedule_nba.go/
// scoring_nba.go.

export const NBA_CATEGORIES = [
  'points', 'rebounds', 'assists', 'steals', 'blocks', 'turnovers', 'three_pm', 'fg_pct', 'ft_pct',
] as const
export type NBACategory = (typeof NBA_CATEGORIES)[number]

export const NBA_CATEGORY_LABELS: Record<NBACategory, string> = {
  points: 'PTS', rebounds: 'REB', assists: 'AST', steals: 'STL', blocks: 'BLK',
  turnovers: 'TO', three_pm: '3PM', fg_pct: 'FG%', ft_pct: 'FT%',
}

export const NBA_SLOT_POSITIONS = ['G', 'F', 'C', 'UTIL', 'BN', 'IR'] as const
export type NBASlotPosition = (typeof NBA_SLOT_POSITIONS)[number]
export const NBA_SLOT_LABELS: Record<NBASlotPosition, string> = {
  G: 'G', F: 'F', C: 'C', UTIL: 'UTIL', BN: 'BENCH', IR: 'IR',
}

export interface NBACategoryEntry {
  category: NBACategory
  value: number
}

// The Players/Roster tab timeframe picker's vocabulary — see
// parseNBAStatPeriod (backend) for exactly what each resolves to.
export const NBA_STAT_PERIODS = [
  'last_season', 'last_season_avg', 'season', 'season_avg', 'last4weeks', 'lastweek',
] as const
export type NBAStatPeriod = (typeof NBA_STAT_PERIODS)[number]
export const NBA_STAT_PERIOD_LABELS: Record<NBAStatPeriod, string> = {
  last_season: 'Last Season', last_season_avg: 'Last Season Avg',
  season: 'Season Total', season_avg: 'Season Avg',
  last4weeks: 'Last 4 Weeks', lastweek: 'Last Week',
}

function nbaStatPeriodParams(period: NBAStatPeriod) {
  const params = new URLSearchParams()
  params.set('period', period)
  return params
}

export interface NBARosterEntry {
  espn_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  team_id: number
  slot: string
  acquired_via: string
  acquired_at: string
  stats?: NBACategoryEntry[]
}

export interface NBAFreeAgent {
  espn_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  stats?: NBACategoryEntry[]
}

// `season` omitted = the league's current season (server default).
const withSeason = (params: URLSearchParams, season?: number) => {
  if (season != null) params.set('season', String(season))
  return params
}

export const getLeagueRostersNBA = (leagueId: number, period: NBAStatPeriod = 'season', season?: number) =>
  request<NBARosterEntry[]>(`/leagues/${leagueId}/rosters-nba?${withSeason(nbaStatPeriodParams(period), season).toString()}`)

export const getLeagueRosterSeasonsNBA = (leagueId: number) =>
  request<{ current: number; seasons: number[] }>(`/leagues/${leagueId}/rosters-nba/seasons`)

// Stats seasons are labeled by start year (2025 = 2025-26).
export const nbaSeasonLabel = (season: number) => `${season}-${String((season + 1) % 100).padStart(2, '0')}`

export const assignLeagueRosterNBA = (
  leagueId: number,
  data: { espn_id: string; team_id: number; slot?: string; acquired_via: string },
  season?: number
) =>
  request<{ status: string }>(`/leagues/${leagueId}/rosters-nba?${withSeason(new URLSearchParams(), season)}`, { method: 'POST', body: JSON.stringify(data) })

export const updateLeagueRosterNBA = (
  leagueId: number,
  espnId: string,
  patch: { team_id?: number; slot?: string },
  season?: number
) =>
  request<{ status: string }>(`/leagues/${leagueId}/rosters-nba/${encodeURIComponent(espnId)}?${withSeason(new URLSearchParams(), season)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })

export const dropLeagueRosterNBA = (leagueId: number, espnId: string, season?: number) =>
  request<{ status: string }>(`/leagues/${leagueId}/rosters-nba/${encodeURIComponent(espnId)}?${withSeason(new URLSearchParams(), season)}`, { method: 'DELETE' })

export const getLeagueFreeAgentsNBA = (
  leagueId: number, position = '', limit = 100, offset = 0, search = '', period: NBAStatPeriod = 'season', season?: number
) => {
  const params = withSeason(nbaStatPeriodParams(period), season)
  if (position) params.set('position', position)
  params.set('limit', String(limit))
  if (offset > 0) params.set('offset', String(offset))
  if (search) params.set('search', search)
  return request<NBAFreeAgent[]>(`/leagues/${leagueId}/free-agents-nba?${params.toString()}`)
}

export interface NBAPlayerSeason {
  season: number
  team: string
  games: number
  stats: NBACategoryEntry[]
}

export interface NBAPlayerComp {
  espn_id: string
  name: string
  season: number
  team: string
  games: number
  /** Age at the matched season, 0 = unknown. */
  age: number
  stats: NBACategoryEntry[]
}

export interface NBADarkoComp {
  name: string
  /** DARKO ending-year season of the matched player-season. */
  season: number
  age: number
  /** 0-100, higher = closer. */
  similarity: number
}

export interface NBADarkoTrendPoint {
  /** DARKO ending-year season (2026 = 2025-26). */
  season: number
  /** Daily Plus-Minus at the end of that season. */
  dpm: number
}

/** DARKO supplement on the player detail; null when the player has no DARKO projection. */
export interface NBADarkoDetail {
  minutes: number
  snapshot_date: string
  comps: NBADarkoComp[]
  trend: NBADarkoTrendPoint[]
}

export interface NBAPlayerDetail {
  espn_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  birth_date: string
  height: number
  weight: number
  college: string
  years_exp: number
  jersey_number: number
  stats: NBACategoryEntry[]
  /** One row per real season this player has any stats for, newest first —
   *  per-game averages, independent of whichever `period` was requested. */
  seasons: NBAPlayerSeason[]
  /** Historical player-seasons (same position) whose per-game stat line
   *  most resembles this player's own best-sample season, closest first. */
  comps: NBAPlayerComp[]
  /** Comp-based next-season projection — null when there isn't enough data
   *  to build one at all (no position, no seasons). See backend
   *  nbaPlayerProjection for the method. */
  projection: NBAProjection | null
  darko: NBADarkoDetail | null
}

export interface NBAProjectionComp {
  espn_id: string
  name: string
  match_season: number
  next_season: number
  similarity: number
  match_stats: NBACategoryEntry[]
  next_stats: NBACategoryEntry[]
}

export interface NBAProjection {
  base_season: number
  target_season: number
  stats: NBACategoryEntry[]
  comp_count: number
  comps: NBAProjectionComp[]
}

export const getNBAPlayer = (espnId: string, period: NBAStatPeriod = 'season', leagueId?: number) => {
  const params = nbaStatPeriodParams(period)
  if (leagueId != null) params.set('league_id', String(leagueId))
  return request<NBAPlayerDetail>(`/nba/players/${encodeURIComponent(espnId)}?${params.toString()}`)
}

/** One external outlet's rank for a player — see docs/stats/nba-consensus-rankings.md. */
export interface NBARankingSource {
  source: string
  rank: number
}

export interface NBARankingItem {
  espn_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  our_rank: number
  consensus_rank_median: number
  source_count: number
  sources: NBARankingSource[]
  stats: NBACategoryEntry[]
}

export interface NBARankingsResponse {
  season: number
  players: NBARankingItem[]
  total: number
}

export const getNBARankings = (season: number, position?: string) => {
  const params = new URLSearchParams({ season: String(season) })
  if (position) params.set('position', position)
  return request<NBARankingsResponse>(`/nba/rankings?${params.toString()}`)
}

/**
 * Native-NBA auction-value board — our own dollar value (a z-score sum over
 * only the categories this league scores, priced by position-scarcity
 * replacement level off this league's own roster slots) alongside a
 * consensus dollar value derived from external rankings. See
 * docs/stats/nba-auction-values.md.
 */
export interface NBADraftPlayer {
  espn_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  stats: NBACategoryEntry[]
  z_scores: NBACategoryEntry[]
  fantasy_value: number
  comp_count: number
  /** Projected minutes per game (DARKO or a rookie's external outlook; 0 for comps). */
  minutes: number
  /** "external" = a published outlook for a rookie DARKO doesn't cover yet. */
  projection_source: 'darko' | 'comps' | 'external'
  /** Inputs the external outlook didn't publish, estimated by the importer. */
  estimated?: string[]
  vor: number
  auction_value: number
  overall_rank: number
  position_rank: number
  tier: number
  consensus_auction_value: number | null
  consensus_position_rank: number | null
  consensus_sources: number
  consensus_derived: boolean
  // Each outlet's own position rank (G/F/C) — the inputs consensus_position_rank's
  // median is computed from. No outlet publishes real auction prices we've
  // imported, so this is rank only, not a second column of dollar opinions.
  source_ranks?: { source: string; rank: number }[]
}

export interface NBADraftSettings {
  num_teams: number
  budget: number
  slots: Record<string, number>
  scoring: Record<string, number>
  overridden: boolean
}

export interface NBAReplacementLevel {
  position: string
  threshold: number
  value: number
}

export interface NBADraftValuesResponse {
  season: number
  budget_per_team: number
  num_teams: number
  settings: NBADraftSettings
  replacement_levels: NBAReplacementLevel[]
  players: NBADraftPlayer[]
  source: NBADraftSource
}

/** Projection engine behind the price: DARKO (default) or the homegrown comp-based projection. */
export type NBADraftSource = 'darko' | 'comps'

export const getNBADraftValues = (leagueId: number, season: number, source: NBADraftSource = 'darko') =>
  request<NBADraftValuesResponse>(`/leagues/${leagueId}/draft-values-nba?season=${season}&source=${source}`)

/**
 * Native-NBA keeper designation — pick up to 3 players off last season's
 * roster to carry into the new one, at a cost derived from what they
 * actually cost last season (+$5/year, floored at $10 for anyone not
 * continuously held by the same team — "the Brian Rule").
 */
export interface NBAKeeperCandidate {
  espn_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
  held_by_team_id: number
  held_by_team_name: string
  last_salary: number
  keeper_cost: number | null
  kept_by_team_id: number | null
  kept_by_team_name: string | null
}

export interface NBAKeeperCandidatesResponse {
  season: number
  max_keepers: number
  candidates: NBAKeeperCandidate[]
}

export const getNBAKeeperCandidates = (leagueId: number, season: number, teamId?: number) => {
  const params = new URLSearchParams({ season: String(season) })
  if (teamId != null) params.set('team_id', String(teamId))
  return request<NBAKeeperCandidatesResponse>(`/leagues/${leagueId}/keepers-nba?${params.toString()}`)
}

export const designateNBAKeeper = (leagueId: number, data: { season: number; team_id: number; espn_id: string }) =>
  request<{ espn_id: string; team_id: number; keeper_cost: number }>(`/leagues/${leagueId}/keepers-nba`, {
    method: 'POST',
    body: JSON.stringify(data),
  })

export const removeNBAKeeper = (leagueId: number, espnId: string, season: number) =>
  request<{ removed: boolean }>(`/leagues/${leagueId}/keepers-nba/${encodeURIComponent(espnId)}?season=${season}`, { method: 'DELETE' })

export const generateLeagueScheduleNBA = (leagueId: number, seasonStartDate: string, season?: number, weeks?: number) =>
  request<{ status: string; season: number; weeks: number; matchups: number }>(
    `/leagues/${leagueId}/schedule-nba/generate`,
    { method: 'POST', body: JSON.stringify({ season, weeks, season_start_date: seasonStartDate }) }
  )

export const scoreLeagueWeekNBA = (leagueId: number, week: number, season?: number) => {
  const params = new URLSearchParams({ week: String(week) })
  if (season) params.set('season', String(season))
  return request<{ status: string; week: number; season: number; matchups: number }>(
    `/leagues/${leagueId}/scoreboard-nba/score?${params.toString()}`, { method: 'POST' }
  )
}

export interface NBACategoryResult extends NBACategoryEntry {
  won: boolean
}

export interface NBAMatchupTeam {
  team_id: number
  name: string
  categories?: NBACategoryResult[]
  categories_won: number
}

export interface NBAMatchup {
  week: number
  status: 'preevent' | 'postevent'
  is_playoffs: string
  teams: NBAMatchupTeam[]
}

export interface NBAScoreboard {
  week: number
  matchups: NBAMatchup[]
}

export const getLeagueScoreboardNBA = (leagueId: number, week?: number) =>
  request<NBAScoreboard>(`/leagues/${leagueId}/scoreboard-nba${week ? `?week=${week}` : ''}`)

export interface NBAStanding {
  team_id: number
  name: string
  rank: number
  wins: number
  losses: number
  ties: number
  percentage: string
  category_wins: number
  category_losses: number
  last5: string[]
}

export const getLeagueStandingsNBA = (leagueId: number) =>
  request<NBAStanding[]>(`/leagues/${leagueId}/standings-nba`)

// --- Free agency (native leagues only) ---
// Teams offer contracts, the player signs the best one — no FAAB, the
// salary cap is the only currency. See free_agency.go.

export interface FAWindow {
  id: number
  season: number
  kind: 'offseason' | 'weekly'
  week: number | null
  opened_at: string
  resolved_at: string | null
}

export interface FAOffer {
  id: number
  window_id: number
  gsis_id: string
  player_name: string
  team_id: number
  team_name: string
  salary: number
  years: number
  priority: number
  status: 'pending' | 'won' | 'lost'
  created_at: string
}

// A free agent's real market value (this league's own auction board), the
// reservation floor derived from it, and his own preferred contract length
// (L*) — the exact numbers an offer is scored against.
export interface FAValuation {
  gsis_id: string
  position: string
  age: number
  auction_value: number
  reservation_value: number
  preferred_years: number
}

export const listFAWindows = (leagueId: number) =>
  request<FAWindow[]>(`/leagues/${leagueId}/fa/windows`)

export const openFAWindow = (leagueId: number, data: { kind?: 'offseason' | 'weekly'; week?: number }) =>
  request<FAWindow>(`/leagues/${leagueId}/fa/windows`, { method: 'POST', body: JSON.stringify(data) })

export const resolveFAWindow = (leagueId: number, windowId: number) =>
  request<{ status: string; signed: { gsis_id: string; name: string; team_id: number; salary: number; years: number }[] }>(
    `/leagues/${leagueId}/fa/windows/${windowId}/resolve`, { method: 'POST' }
  )

export const listFAOffers = (leagueId: number, windowId?: number, teamId?: number) => {
  const params = new URLSearchParams()
  if (windowId) params.set('window_id', String(windowId))
  if (teamId) params.set('team_id', String(teamId))
  const qs = params.toString()
  return request<FAOffer[]>(`/leagues/${leagueId}/fa/offers${qs ? `?${qs}` : ''}`)
}

export const createFAOffer = (
  leagueId: number,
  data: { gsis_id: string; team_id: number; salary: number; years: number; priority?: number }
) =>
  request<FAOffer>(`/leagues/${leagueId}/fa/offers`, { method: 'POST', body: JSON.stringify(data) })

export const withdrawFAOffer = (leagueId: number, offerId: number) =>
  request<{ status: string }>(`/leagues/${leagueId}/fa/offers/${offerId}`, { method: 'DELETE' })

export const reorderFAOffers = (leagueId: number, teamId: number, offerIds: number[]) =>
  request<{ status: string }>(`/leagues/${leagueId}/fa/offers/priority`, {
    method: 'PUT',
    body: JSON.stringify({ team_id: teamId, offer_ids: offerIds }),
  })

export const getFAValuations = (leagueId: number, gsisIds: string[]) =>
  request<FAValuation[]>(`/leagues/${leagueId}/fa/valuations?gsis_ids=${gsisIds.map(encodeURIComponent).join(',')}`)

// --- Draft picks & trades (native leagues only) ---

// Named LeagueDraftPick, not DraftPick — that name is already taken below by
// the Yahoo keeper-draft-results type.
export interface LeagueDraftPick {
  id: number
  season: number
  round: number
  original_team_id: number
  original_team_name: string
  current_team_id: number
  current_team_name: string
  overall_pick: number | null
  used_on_gsis_id: string | null
  used_on_name: string | null
}

export const getLeagueDraftPicks = (leagueId: number, season?: number, teamId?: number) => {
  const params = new URLSearchParams()
  if (season) params.set('season', String(season))
  if (teamId) params.set('team_id', String(teamId))
  const qs = params.toString()
  return request<LeagueDraftPick[]>(`/leagues/${leagueId}/picks${qs ? `?${qs}` : ''}`)
}

export const generateLeagueDraftPicks = (leagueId: number, season?: number, rounds?: number) =>
  request<{ status: string; season: number; rounds: number; picks: number }>(`/leagues/${leagueId}/picks/generate`, {
    method: 'POST',
    body: JSON.stringify({ season, rounds }),
  })

// Salary and contract length are derived server-side from the pick's own
// draft slot (the rookie scale) — not sent here. A fixed, knowable-in-advance
// price is the point of trading a pick before it's known who gets drafted
// with it; see backend rookie_scale.go.
export const spendLeagueDraftPick = (
  leagueId: number,
  pickId: number,
  data: { gsis_id: string; slot?: string }
) =>
  request<{ status: string }>(`/leagues/${leagueId}/picks/${pickId}/use`, { method: 'POST', body: JSON.stringify(data) })

export interface TradeAsset {
  kind: 'player' | 'pick'
  gsis_id?: string
  pick_id?: number
  to_team_id: number
}

export const createLeagueTrade = (leagueId: number, assets: TradeAsset[]) =>
  request<{ status: string; moves: unknown[] }>(`/leagues/${leagueId}/trades`, {
    method: 'POST',
    body: JSON.stringify({ assets }),
  })

export interface LeagueTransaction {
  kind: 'draft' | 'auction' | 'trade' | 'add' | 'drop' | 'keeper' | 'rollover' | 'sign'
  payload: Record<string, unknown>
  created_at: string
}

export const getLeagueTransactions = (leagueId: number, season?: number) =>
  request<LeagueTransaction[]>(`/leagues/${leagueId}/transactions${season ? `?season=${season}` : ''}`)

export const rolloverLeague = (leagueId: number, toSeason?: number, rounds?: number) =>
  request<{ status: string; from_season: number; to_season: number }>(`/leagues/${leagueId}/rollover`, {
    method: 'POST',
    body: JSON.stringify({ to_season: toSeason, rounds }),
  })

// --- Keepers ---

export interface KeeperRules {
  cost_increase: number    // $ increase per year kept
  undrafted_base: number   // base $ for undrafted / FA players
  max_years: number | null // null = unlimited
}

export interface DraftPick {
  player_key: string
  player_name: string
  position: string
  image_url?: string
  team_key: string
  owner_team_id: number
  owner_team_name: string
  draft_cost: number       // original auction price (0 = snake / undrafted)
  keeper_cost: number      // projected cost if kept this year
  years_kept: number       // 0 = not on user's wishlist
  not_keepable: boolean    // true if max_years exceeded
  undrafted: boolean       // true if picked up off waivers
  stats?: RosterStat[]     // season stats mapped to scoring categories
}

export interface KeeperPlayer {
  player_key: string
  name: string
  position: string
}

export interface KeeperWishlistEntry {
  id: number
  team_id: number
  player_key: string
  player_name: string
  position: string
  draft_cost: number | null // null if undrafted
  years_kept: number
}

export const getKeeperRules = (leagueId: number) =>
  request<KeeperRules>(`/leagues/${leagueId}/keeper-rules`)

export const updateKeeperRules = (leagueId: number, rules: KeeperRules) =>
  request<KeeperRules>(`/leagues/${leagueId}/keeper-rules`, {
    method: 'PUT',
    body: JSON.stringify(rules),
  })

export const getLeagueDraftResults = (leagueId: number) =>
  request<DraftPick[]>(`/leagues/${leagueId}/draftresults`)

export const getLeagueKeepers = (leagueId: number) =>
  request<KeeperPlayer[]>(`/leagues/${leagueId}/keepers`)

export const listTeamKeeperWishlist = (teamId: number) =>
  request<KeeperWishlistEntry[]>(`/teams/${teamId}/keepers`)

export const addKeeperWishlist = (
  teamId: number,
  playerKey: string,
  data: { player_name: string; position?: string; draft_cost?: number | null; years_kept?: number }
) =>
  request<KeeperWishlistEntry>(
    `/teams/${teamId}/keepers/${encodeURIComponent(playerKey)}`,
    { method: 'POST', body: JSON.stringify(data) }
  )

export const removeKeeperWishlist = (teamId: number, playerKey: string) =>
  request<void>(
    `/teams/${teamId}/keepers/${encodeURIComponent(playerKey)}`,
    { method: 'DELETE' }
  )

export const submitKeepers = (teamId: number) =>
  request<void>(`/teams/${teamId}/keepers/submit`, { method: 'POST' })

export const unsubmitKeepers = (teamId: number) =>
  request<void>(`/teams/${teamId}/keepers/submit`, { method: 'DELETE' })

export interface KeeperSummaryEntry {
  team_id: number
  team_name: string
  logo_url?: string
  submitted: boolean
  submitted_at?: string
  keepers: KeeperWishlistEntry[]
}

export const getKeeperSummary = (leagueId: number) =>
  request<KeeperSummaryEntry[]>(`/leagues/${leagueId}/keeper-summary`)

// --- Rankings / Analysis ---

export interface CategoryStats {
  label: string
  sort_order: string
  mean: number
  stdev: number
  weight: number  // mean-normalised; 1.0 = average category weight
}

export interface PlayerCategoryScore {
  label: string
  value: number
  z_score: number
  percentile: number
}

export interface RankingTrajectoryPoint {
  season: number
  fpts_ppr_pg: number
}

export interface RankedPlayer {
  player_key: string
  gsis_id?: string  // present when player can be resolved to an NFL player
  name: string
  headshot_url?: string
  position: string
  team_abbr: string
  owner_team_key: string
  overall_score: number
  overall_rank: number
  position_score: number  // z-score relative to same-position peers
  position_rank: number
  total_points?: number   // raw fantasy points (points leagues only)
  category_scores: PlayerCategoryScore[]
  trajectory?: RankingTrajectoryPoint[]  // year-over-year fpts_ppr_pg from season profiles
  player_grade?: number | null
  yoy_trend?: number | null
  notes?: SituationalNote[]
}

export interface ReplacementLevel {
  position: string
  threshold: number  // number of starters league-wide
  points: number     // fantasy points of the replacement-level player
}

export interface LeagueRankings {
  stat_type: string
  scoring_mode: string  // "points" (NFL) or "categories" (NBA)
  categories: CategoryStats[]
  players: RankedPlayer[]
  replacement_levels?: ReplacementLevel[]  // points leagues only
}

export const getLeagueRankings = (leagueId: number, statType = 'season') =>
  request<LeagueRankings>(`/leagues/${leagueId}/rankings?stat_type=${encodeURIComponent(statType)}`)

// --- Players (local DB) ---

export const listPlayers = () => request<Player[]>('/players')
export const getPlayer = (id: number) => request<Player>(`/players/${id}`)
export const createPlayer = (data: Omit<Player, 'id'>) =>
  request<Player>('/players', { method: 'POST', body: JSON.stringify(data) })

// --- Projections ---

export interface ProjPlayerListItem {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  age: number
  target_season: number
  proj_fpts: number
  proj_fpts_ppr: number
  proj_fpts_half: number
  proj_fpts_ppr_pg: number
  confidence: number
  comp_count: number
  uniqueness: 'common' | 'moderate' | 'rare' | 'unique'
  overall_rank: number
  position_rank: number
  player_grade: number | null
  grade_rank: number | null
  notes?: SituationalNote[]
}

export interface ProjListResponse {
  season: number
  players: ProjPlayerListItem[]
  total: number
}

export interface ProjTrajPoint {
  season: number
  age: number
  fpts_ppr_pg: number
  fpts_pg: number
  growth: number
}

export interface ProjComp {
  gsis_id: string
  name: string
  match_season: number
  match_age: number
  similarity: number
  weight: number
  headshot_url: string
  match_profile: Record<string, number>
  pre_match: ProjTrajPoint[]
  trajectory: ProjTrajPoint[]
  matching_dims: string[]
  divergent_dims: string[]
}

export interface ProjConfidence {
  overall: number
  similarity: number
  comp_count: number
  agreement: number
  sample_depth: number
  data_quality: number
}

export interface ProjStats {
  fpts_pg: number
  fpts_ppr_pg: number
  pass_yds_pg: number
  pass_td_pg: number
  rush_yds_pg: number
  rush_td_pg: number
  rec_pg: number
  rec_yds_pg: number
  rec_td_pg: number
  fg_made_pg: number
  pat_made_pg: number
  games: number
  fpts: number
  fpts_ppr: number
  fpts_half: number
  // Outcome distribution from the comp set (season-total PPR points).
  // p10 ≈ floor, p90 ≈ ceiling; p10 === p90 means too few comps to estimate.
  fpts_ppr_stdev_pg: number
  fpts_ppr_p10: number
  fpts_ppr_p50: number
  fpts_ppr_p90: number
}

export interface HistoricalSeason {
  season: number
  age: number
  fpts_ppr_pg: number
  fpts_pg: number
  games: number
}

export interface ProjDetailResponse {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  age: number
  base_season: number
  target_season: number
  projection: ProjStats
  confidence: ProjConfidence
  comp_count: number
  uniqueness: 'common' | 'moderate' | 'rare' | 'unique'
  comps: ProjComp[]
  historical: HistoricalSeason[]
  player_grade: number | null
}

export const getProjections = (params: {
  season?: number
  position?: string
  sort?: string
  limit?: number
  offset?: number
}) => {
  const qs = new URLSearchParams()
  if (params.season) qs.set('season', String(params.season))
  if (params.position) qs.set('position', params.position)
  if (params.sort) qs.set('sort', params.sort)
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.offset) qs.set('offset', String(params.offset))
  const q = qs.toString()
  return request<ProjListResponse>(`/projections${q ? `?${q}` : ''}`)
}

export const getProjectionDetail = (gsisId: string, season?: number) => {
  const qs = season ? `?season=${season}` : ''
  return request<ProjDetailResponse>(`/projections/${encodeURIComponent(gsisId)}${qs}`)
}

// --- Public Rankings (projection + format-based, no league/Yahoo required) ---

export type RankingsFormat = 'ppr' | 'half' | 'standard'

export interface PublicRankedPlayer {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  age: number
  games: number
  fpts: number
  fpts_pg: number
  confidence: number
  comp_count: number
  uniqueness: 'common' | 'moderate' | 'rare' | 'unique'
  overall_rank: number
  position_rank: number
  player_grade: number | null
}

export interface PublicRankingsResponse {
  season: number
  format: RankingsFormat
  players: PublicRankedPlayer[]
  total: number
}

export const getPublicRankings = (params: {
  season?: number
  format?: RankingsFormat
  position?: string
  limit?: number
  offset?: number
}) => {
  const qs = new URLSearchParams()
  if (params.season) qs.set('season', String(params.season))
  if (params.format) qs.set('format', params.format)
  if (params.position) qs.set('position', params.position)
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.offset) qs.set('offset', String(params.offset))
  const q = qs.toString()
  return request<PublicRankingsResponse>(`/rankings${q ? `?${q}` : ''}`)
}

// --- Draft Values (league-specific auction values) ---

export interface DraftReplacementLevel {
  position: string
  starter_slots: number
  threshold: number
  points: number
}

export interface DraftPlayer {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  age: number
  proj_fpts: number
  proj_fpts_ppr: number
  proj_fpts_half: number
  proj_fpts_ppr_pg: number
  proj_league_fpts: number
  /** Per-game points in this league's actual scoring (not fixed full-PPR). */
  proj_league_ppg: number
  confidence: number
  comp_count: number
  uniqueness: 'common' | 'moderate' | 'rare' | 'unique'
  vor: number
  auction_value: number
  overall_rank: number
  position_rank: number
  /** Players at the same position whose value is close enough to be interchangeable. 1 = best. */
  tier: number
  /** Market price on this league's dollar scale. null where no source covers him. */
  consensus_auction_value: number | null
  consensus_position_rank: number | null
  consensus_sources: number
  /** true = inferred from consensus rank; false = an imported market price. */
  consensus_derived: boolean
  trajectory?: RankingTrajectoryPoint[]
  player_grade: number | null
  notes?: SituationalNote[]
}

/** The settings a board was computed with, in the vocabulary overrides use. */
export interface DraftSettingsResponse {
  num_teams: number
  budget: number
  format: string
  /** Editable roster slots: QB, RB, WR, TE, FLEX, SFLEX, K, DEF. */
  slots: Record<string, number>
  /** Points per stat category, keyed by canonical stat name (e.g. "pass_yds"). */
  scoring: Record<string, number>
  overridden: boolean
}

export interface DraftValuesResponse {
  season: number
  budget_per_team: number
  num_teams: number
  scoring_format: string
  settings: DraftSettingsResponse
  replacement_levels: DraftReplacementLevel[]
  players: DraftPlayer[]
}

export interface DraftValuesParams {
  season?: number
  /** 'league' keeps the league's own reception scoring; the rest force a format. */
  format?: string
  budget?: number
  teams?: number
  /** Roster override, e.g. `QB:1,RB:2,WR:3,TE:1,FLEX:1,SFLEX:1,K:1,DEF:1`. */
  slots?: string
  /** Per-stat point-value override, e.g. `pass_yds:0.04,pass_td:4,rec:1`. Wins over `format`. */
  scoring?: string
}

export const getDraftValues = (leagueId: number, params: DraftValuesParams) => {
  const qs = new URLSearchParams()
  if (params.season) qs.set('season', String(params.season))
  if (params.format && params.format !== 'league') qs.set('format', params.format)
  if (params.budget) qs.set('budget', String(params.budget))
  if (params.teams) qs.set('teams', String(params.teams))
  if (params.slots) qs.set('slots', params.slots)
  if (params.scoring) qs.set('scoring', params.scoring)
  const q = qs.toString()
  return request<DraftValuesResponse>(`/leagues/${leagueId}/draft-values${q ? `?${q}` : ''}`)
}

// --- Draft Prep (personal board: tags + custom ranking) ---

/** +1 target, -1 avoid. null = no opinion (0 is not a value). */
export type InterestLevel = -1 | 1

export interface DraftPrepEntry {
  gsis_id: string
  interest: InterestLevel | null
  custom_rank: number | null
  /** Overrides the algorithm's tier for this player. null = use the computed tier. */
  custom_tier: number | null
  note: string
  /** What you plan to pay. null = not in the team plan ($0 is a real bid). */
  planned_cost: number | null
  /**
   * Your own valuation, distinct from the algorithm's `auction_value`. null =
   * no opinion yet. Set directly, or filled in automatically when the player
   * is moved on the board or in the tiers view (interpolated between the
   * players that now flank it).
   */
  my_value: number | null
  /** 'user' = typed by hand; 'derived' = auto-filled by a move's interpolation.
   *  null whenever my_value is null. */
  my_value_source: 'user' | 'derived' | null
  /** True if the player is already locked to a team this year — off the
   *  board, not a target/avoid opinion. Defaults false. */
  kept: boolean
  /** The keeper's locked-in salary, when known. null when kept is false, or
   *  true but the cost isn't known/applicable. */
  kept_cost: number | null
}

export interface DraftPrepResponse {
  season: number
  players: DraftPrepEntry[]
}

export const getDraftPrep = (leagueId: number, season: number) =>
  request<DraftPrepResponse>(`/leagues/${leagueId}/draft-prep?season=${season}`)

export const setDraftPrepPlayer = (
  leagueId: number,
  season: number,
  gsisId: string,
  body: { interest: InterestLevel | null; custom_rank: number | null; custom_tier: number | null; note: string; planned_cost: number | null; my_value: number | null; my_value_source: 'user' | 'derived' | null; kept: boolean; kept_cost: number | null },
) =>
  request<DraftPrepEntry>(`/leagues/${leagueId}/draft-prep/${gsisId}?season=${season}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })

// --- NBA draft prep ---
// Simplified relative to the NFL board above (no custom_rank/tier,
// planned_cost, my_value) — native NBA leagues have no auction dollars or
// tiering system yet, so there's nothing for a cost or tier field to mean.

export interface DraftPrepEntryNBA {
  espn_id: string
  interest: InterestLevel | null
  note: string
}

export interface DraftPrepResponseNBA {
  season: number
  players: DraftPrepEntryNBA[]
}

export const getDraftPrepNBA = (leagueId: number, season: number) =>
  request<DraftPrepResponseNBA>(`/leagues/${leagueId}/draft-prep-nba?season=${season}`)

export const setDraftPrepPlayerNBA = (
  leagueId: number,
  season: number,
  espnId: string,
  body: { interest: InterestLevel | null; note: string },
) =>
  request<DraftPrepEntryNBA>(`/leagues/${leagueId}/draft-prep-nba/${espnId}?season=${season}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })

/** Replaces the whole board order — position in the array becomes the rank. */
export const reorderDraftPrep = (leagueId: number, season: number, gsisIds: string[]) =>
  request<{ ranked: number }>(`/leagues/${leagueId}/draft-prep/order?season=${season}`, {
    method: 'PUT',
    body: JSON.stringify({ gsis_ids: gsisIds }),
  })

// --- NFL Player Detail ---

export interface NFLPlayerMeta {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  birth_date: string
  height: number
  weight: number
  college: string
  years_exp: number
  entry_year: number
  rookie_year: number
  draft_club: string
  draft_number: number
  jersey_number: number
  yahoo_id: string
}

export interface NFLSeasonStats {
  season: number
  age: number
  team: string
  games: number
  completions: number
  pass_attempts: number
  pass_yards: number
  pass_tds: number
  interceptions: number
  sacks: number
  carries: number
  rush_yards: number
  rush_tds: number
  fumbles: number
  receptions: number
  targets: number
  rec_yards: number
  rec_tds: number
  fg_made: number
  fg_att: number
  fg_long: number
  pat_made: number
  fpts_ppr: number
  fpts: number
  fpts_ppr_pg: number
  fpts_pg: number
  tags: string[]
}

export interface NFLPlayerGradeSeason {
  season: number
  overall: number
  production: number
  efficiency: number
  usage: number
  durability: number
  career_phase: string
  yoy_trend: number | null
}

export interface NFLPlayerContract {
  league_id: number
  league_name: string
  team_id: number
  team_name: string
  slot: string
  salary: number
  years_total: number | null
  years_used: number
}

export interface NFLPlayerDetailResponse {
  player: NFLPlayerMeta
  seasons: NFLSeasonStats[]
  projection: ProjDetailResponse | null
  grades: NFLPlayerGradeSeason[]
  /** External context the stats-based projection can't see. See SituationalNote. */
  notes: SituationalNote[]
  /** Present only when fetched with a leagueId the player is actually
   *  rostered in and the caller is logged in — see backend nflPlayerContract. */
  contract?: NFLPlayerContract
}

// leagueId is optional — pass it when navigating from a native league's
// Roster/Players tab so the page can show this player's contract there.
export const getNFLPlayer = (gsisId: string, leagueId?: number) =>
  request<NFLPlayerDetailResponse>(
    `/nfl/players/${encodeURIComponent(gsisId)}${leagueId ? `?league_id=${leagueId}` : ''}`
  )

// --- Player Grades (real-life value) ---

export interface GradePlayerItem {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  age: number
  overall: number
  production: number
  efficiency: number
  usage: number
  durability: number
  career_phase: string
  yoy_trend: number | null
  overall_rank: number
  position_rank: number
  notes?: SituationalNote[]
}

export interface GradeListResponse {
  season: number
  players: GradePlayerItem[]
  total: number
}

export interface GradePlayerDetailResponse {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  seasons: NFLPlayerGradeSeason[]
}

export const getGrades = (params: {
  season?: number
  position?: string
  limit?: number
  offset?: number
}) => {
  const qs = new URLSearchParams()
  if (params.season) qs.set('season', String(params.season))
  if (params.position) qs.set('position', params.position)
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.offset) qs.set('offset', String(params.offset))
  const q = qs.toString()
  return request<GradeListResponse>(`/grades${q ? `?${q}` : ''}`)
}

export const getPlayerGrades = (gsisId: string) =>
  request<GradePlayerDetailResponse>(`/grades/${encodeURIComponent(gsisId)}`)

// --- Consensus divergences ---
// Compares our comp-based projection rank against the median rank/ADP from
// external expert sources, within position group. A divergence is a prompt to
// look, not a verdict — nothing here feeds back into the projections.

export interface SituationalNote {
  category: string
  summary: string
  impact_direction: 'positive' | 'negative' | 'neutral'
  impact_magnitude: 'major' | 'moderate' | 'minor'
  confidence: string
  source: string
  reported_date: string
  /** 'player' = about this player; 'team' = team-wide context affecting them. */
  scope: 'player' | 'team'
  /** True when reported (or, absent that, imported) within the last few days. */
  is_new: boolean
}

export interface DivergenceItem {
  gsis_id: string
  name: string
  position: string
  position_group: string
  team: string
  headshot_url: string
  our_rank: number
  consensus_rank_median: number
  source_count: number
  /** our_rank - consensus_rank_median. Positive = we rank them lower than consensus. */
  rank_delta: number
  proj_fpts_ppr: number
  notes: SituationalNote[]
}

export interface DivergenceListResponse {
  season: number
  format: string
  players: DivergenceItem[]
  total: number
}

/**
 * The divergence API uses the DB's format vocabulary ('half_ppr'), while the
 * projections/rankings UI uses 'half'. Map at this boundary so neither side
 * has to change.
 */
export const toDivergenceFormat = (f: RankingsFormat): string =>
  f === 'half' ? 'half_ppr' : f

export const getDivergences = (params: {
  season?: number
  format?: RankingsFormat
  position?: string
  limit?: number
  offset?: number
}) => {
  const qs = new URLSearchParams()
  if (params.season) qs.set('season', String(params.season))
  if (params.format) qs.set('format', toDivergenceFormat(params.format))
  if (params.position) qs.set('position', params.position)
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.offset) qs.set('offset', String(params.offset))
  const q = qs.toString()
  return request<DivergenceListResponse>(`/divergences${q ? `?${q}` : ''}`)
}

// --- League message board ---
// Native leagues only. Authorship is a team, not a separate manager
// identity — this app has no concept of one beyond team ownership, so
// posts carry the same author shape as trades/rosters do.

export interface PostAuthor {
  team_id: number
  name: string
}

export interface PostReaction {
  reaction: string
  count: number
  mine: boolean
}

export interface AttachedPlayer {
  gsis_id: string
  name: string
  position: string
  team: string
  headshot_url?: string
}

export interface PollOption {
  id: number
  label: string
  votes: number
}

export interface Poll {
  options: PollOption[]
  total_votes: number
  my_option_id?: number
  closes_at?: string
  votes_visible: 'after_voting' | 'always'
}

export interface Post {
  id: number
  parent_id?: number
  author: PostAuthor
  title?: string
  body: string
  image_url?: string
  attached_player?: AttachedPlayer
  is_pinned: boolean
  is_deleted: boolean
  mine: boolean
  edited_at?: string
  created_at: string
  reactions?: PostReaction[]
  reply_count?: number
  last_activity_at?: string
  unread?: boolean
  poll?: Poll
}

export type FeedItem =
  | { kind: 'post'; post: Post }
  | { kind: 'event'; event_text: string; event_link: string; event_at: string }

export interface LeagueFeedResponse {
  items: FeedItem[]
  unread_count: number
}

export type ThreadFilter = 'all' | 'unread' | 'mentions' | 'mine'

export interface ThreadListResponse {
  threads: Post[]
  total: number
  has_more: boolean
}

export interface ThreadDetailResponse {
  thread: Post
  replies: Post[]
}

export const getLeagueFeed = (leagueId: number) =>
  request<LeagueFeedResponse>(`/leagues/${leagueId}/feed`)

export const listLeagueThreads = (leagueId: number, filter: ThreadFilter = 'all', offset = 0, limit = 25) => {
  const qs = new URLSearchParams()
  if (filter !== 'all') qs.set('filter', filter)
  if (offset) qs.set('offset', String(offset))
  if (limit !== 25) qs.set('limit', String(limit))
  const q = qs.toString()
  return request<ThreadListResponse>(`/leagues/${leagueId}/threads${q ? `?${q}` : ''}`)
}

export const getLeagueThread = (leagueId: number, threadId: number) =>
  request<ThreadDetailResponse>(`/leagues/${leagueId}/threads/${threadId}`)

export interface CreatePostRequest {
  title?: string
  body: string
  image_url?: string
  attached_gsis_id?: string
  poll_options?: { label: string }[]
  poll_closes_at?: string
  poll_votes_visible?: 'after_voting' | 'always'
}

export const createLeagueThread = (leagueId: number, data: CreatePostRequest) =>
  request<Post>(`/leagues/${leagueId}/threads`, { method: 'POST', body: JSON.stringify(data) })

export const createLeagueReply = (leagueId: number, threadId: number, data: CreatePostRequest) =>
  request<Post>(`/leagues/${leagueId}/threads/${threadId}/replies`, { method: 'POST', body: JSON.stringify(data) })

export const markThreadRead = (leagueId: number, threadId: number) =>
  request<{ ok: boolean }>(`/leagues/${leagueId}/threads/${threadId}/read`, { method: 'POST' })

export const pinLeagueThread = (leagueId: number, threadId: number, pinned: boolean) =>
  request<Post>(`/leagues/${leagueId}/threads/${threadId}/pin`, { method: 'PUT', body: JSON.stringify({ pinned }) })

export const editLeaguePost = (leagueId: number, postId: number, body: string) =>
  request<Post>(`/leagues/${leagueId}/posts/${postId}`, { method: 'PUT', body: JSON.stringify({ body }) })

export const deleteLeaguePost = (leagueId: number, postId: number) =>
  request<{ ok: boolean }>(`/leagues/${leagueId}/posts/${postId}`, { method: 'DELETE' })

export const toggleLeaguePostReaction = (leagueId: number, postId: number) =>
  request<Post>(`/leagues/${leagueId}/posts/${postId}/react`, { method: 'POST' })

export const voteLeaguePoll = (leagueId: number, postId: number, optionId: number) =>
  request<Post>(`/leagues/${leagueId}/posts/${postId}/vote`, { method: 'POST', body: JSON.stringify({ option_id: optionId }) })
