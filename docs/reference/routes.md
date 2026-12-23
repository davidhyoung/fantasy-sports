# Routes

_Current state only. Moved from `CLAUDE.md` on 2026-12-22, wording unchanged, so "above" and
"below" may point to a section that now lives in another file in this folder._

Frontend (nav: Leagues, Draft Prep, Statistics, Wiki):
```
/                                       Leagues home — hero, league list, Player Outlooks
/draft-prep                             Draft Prep — board (ranks, interest scale −3..+3, notes) + dockable team panel
/wiki                                   Stat-engine reference — grades, projections, rankings, auction pricing, tiering, consensus (static, no auth)
/leagues                                → redirect to /
/leagues/{id}                           League detail (Standings/Roster[native]/Scoreboard/Players/Draft/Free Agency[native]/Messages[native]/My Team[Yahoo])
/leagues/{id}?tab=draft&sub=values|keepers  Draft tab sub-sections (?tab=keepers redirects here)
/leagues/{id}/my-team                   → redirect to /leagues/{id}?tab=my-team (Roster tab for native)
/leagues/{leagueId}/matchup/{week}/{t1}/{t2}
/teams/{id}                             Team roster — Yahoo, or a redirect into the league's Roster tab for native
/statistics?view=projections|grades     Player data — projections + real-life grades
/rankings, /projections                 → redirect to /statistics?view=...
/divergences                            Full consensus-divergence table (linked from Home)
/players/{gsisId}                       Player detail
/projections/{gsisId}                   → redirect to /players/{gsisId}
```

API:
```
Public:
  GET  /auth/login, /auth/callback, /auth/logout
  GET  /api/health
  GET  /api/leagues, GET /api/leagues/{id}
  GET  /api/leagues/{id}/teams
  GET  /api/teams/{id}
  GET/POST /api/players, GET /api/players/{id}
  GET  /api/projections?season=&position=&sort=&limit=&offset=
  GET  /api/projections/{gsisId}?season=
  GET  /api/nfl/players/{gsisId}?league_id=   — full player detail; league_id adds `contract` (native-league team/slot/salary/years), only if the caller has a session
  GET  /api/nfl/players/by-yahoo/{yahooKey}   — resolves Yahoo key → HTTP redirect to /api/nfl/players/{gsisId}
  GET  /api/grades?season=&position=&limit=&offset= — position supports comma-separated (e.g. RB,WR,TE)
  GET  /api/grades/{gsisId}                  — all seasons of grades for a player
  GET  /api/rankings?season=&format=ppr|half|standard&position=&limit=&offset= — projection-based public rankings (no Yahoo, no login)
  GET  /api/divergences?season=&format=ppr|half_ppr|standard&position=&limit=&offset= — projection vs consensus gaps + situational notes
  GET  /api/nba/players/{espnId}?period=&league_id= — NBA player detail: metadata, aggregated category stats, career seasons, historical comps, live on-demand projection
  GET  /api/nba/rankings?season=&position=&limit=&offset= — batch-computed comp-based NBA projection rank + external consensus median + every individual source's rank (no league, no auth — see docs/stats/nba-consensus-rankings.md)

Protected (RequireAuth):
  GET  /api/auth/me
  POST /api/sync
  POST /api/leagues                                      — creates a native league (settings + teams, one transaction)
  GET  /api/leagues/{id}/settings                         — native leagues only
  PUT  /api/leagues/{id}/settings                         — commissioner only; replaces slots/scoring/budget/num_teams wholesale
  POST /api/leagues/{id}/teams                            — commissioner only
  PUT  /api/leagues/{id}/teams/{teamId}                   — commissioner only; {name?, claim?} — renames and/or claims/releases the team as the caller's own
  DELETE /api/leagues/{id}/teams/{teamId}                 — commissioner only
  GET  /api/leagues/{id}/rosters                          — every rostered player + contract terms + per-category projected stats, native only
  POST /api/leagues/{id}/rosters                          — commissioner only; {gsis_id, team_id, slot, acquired_via, salary, years_total}; 409 if already rostered
  PUT  /api/leagues/{id}/rosters/{gsisId}                 — commissioner only; move team (trade), slot, and/or contract terms
  DELETE /api/leagues/{id}/rosters/{gsisId}               — commissioner only; drop to free agency (contract cascades, writes dead money)
  GET  /api/leagues/{id}/free-agents?position=&season=&limit=&offset=&search= — unrostered players in a native league
  GET  /api/leagues/{id}/rosters-nba?season=                — native NBA league roster for a season (default: league's current; rows are per-season, so a new season starts empty until keepers are re-added)
  GET  /api/leagues/{id}/rosters-nba/seasons                — seasons the Roster tab's year picker offers (those with rows + current)
  POST /api/leagues/{id}/rosters-nba                        — commissioner only; {espn_id, team_id, slot?, acquired_via}
  PUT  /api/leagues/{id}/rosters-nba/{espnId}                — commissioner only; {team_id?, slot?}
  DELETE /api/leagues/{id}/rosters-nba/{espnId}              — commissioner only; drop to free agency
  GET  /api/leagues/{id}/free-agents-nba?position=&limit=&offset=&search= — unrostered players in a native NBA league
  POST /api/leagues/{id}/schedule-nba/generate               — commissioner only; {season?, weeks?, season_start_date} (required — week N = that date + 7*(N-1))
  POST /api/leagues/{id}/scoreboard-nba/score?week=N&season= — commissioner only; freezes that week's per-category roto results
  GET  /api/leagues/{id}/scoreboard-nba?week=N               — category breakdown per team per matchup
  GET  /api/leagues/{id}/standings-nba                       — match record + cumulative category record
  GET  /api/leagues/{id}/draft-values-nba?season=&budget=&teams=&slots=&scoring=&source=darko|comps — league-category-weighted auction $ board + derived consensus $; darko adds rookies from an external outlook (native NBA only — see docs/stats/nba-auction-values.md)
  GET  /api/leagues/{id}/keepers-nba?season=&team_id=         — keeper candidates: every player on last season's league-wide roster, priced as a keeper (see "Native NBA keepers" below)
  POST /api/leagues/{id}/keepers-nba                          — {season, team_id, espn_id}; designates a keeper, cost computed server-side; 409 if already kept or 422 if the team already has 3
  DELETE /api/leagues/{id}/keepers-nba/{espnId}?season=       — un-designates a keeper
  GET  /api/leagues/{id}/draft-prep-nba?season=              — personal NBA draft board: interest flag + note per (user, league, season)
  PUT  /api/leagues/{id}/draft-prep-nba/{espnId}?season=     — {interest, note}; all-empty deletes the row
  GET  /api/leagues/{id}/teams/{teamId}/cap?seasons=N      — hard-cap breakdown (budget, banked, active spend, dead money, available, roster count/max) for current + N future seasons
  GET  /api/leagues/{id}/picks?season=&team_id=            — tradable future draft picks
  POST /api/leagues/{id}/picks/generate                    — commissioner only; {season?, rounds?}; idempotent
  POST /api/leagues/{id}/picks/{pickId}/use                — commissioner only; {gsis_id, slot?}; spends the pick — salary/years derived from rookie scale, not client-set
  POST /api/leagues/{id}/trades                            — commissioner only; {assets:[{kind:"player"|"pick", gsis_id?, pick_id?, to_team_id}]}; ≥2 assets, ≥2 teams involved
  GET  /api/leagues/{id}/transactions?season=               — recent league activity (draft/trade/rollover/sign/drop), newest first
  POST /api/leagues/{id}/fa/windows                          — commissioner only; {kind?: "offseason"|"weekly", week?}; 409 if one's already open
  GET  /api/leagues/{id}/fa/windows                          — every window this league has opened, newest first
  POST /api/leagues/{id}/fa/windows/{windowId}/resolve        — commissioner only; runs every pending offer to a conclusion, signs winners, 409 if already resolved
  GET  /api/leagues/{id}/fa/offers?window_id=&team_id=       — offers for a window (defaults to the currently open one)
  POST /api/leagues/{id}/fa/offers                            — commissioner only; {gsis_id, team_id, salary, years, priority?}; upserts on window+player+team
  DELETE /api/leagues/{id}/fa/offers/{offerId}                — commissioner only; withdraws a pending offer in a still-open window
  PUT  /api/leagues/{id}/fa/offers/priority                   — commissioner only; {team_id, offer_ids:[...]}; array position becomes priority order
  GET  /api/leagues/{id}/fa/valuations?gsis_ids=a,b,c        — each player's auction value, reservation floor, preferred contract length
  POST /api/leagues/{id}/rollover                          — commissioner only; {to_season?, rounds?}; 422s if a free-agency window is still open
  GET  /api/leagues/{id}/scoreboard?week=N                — Yahoo API for Yahoo leagues, league_matchups for native
  POST /api/leagues/{id}/schedule/generate                — commissioner only, native only; {season?, weeks?}; idempotent
  POST /api/leagues/{id}/scoreboard/score?week=N&season=  — commissioner only, native only; freezes that week's matchup points from real stats
  GET  /api/leagues/{id}/standings                        — Yahoo API for Yahoo leagues, aggregated from league_matchups for native
  GET  /api/leagues/{id}/players?search=q
  GET  /api/leagues/{id}/players/available?position=&start=&status=
  GET  /api/leagues/{id}/draftresults
  GET  /api/leagues/{id}/keepers
  GET/PUT /api/leagues/{id}/keeper-rules
  GET  /api/leagues/{id}/keeper-summary
  GET  /api/leagues/{id}/rankings?stat_type=season
  GET  /api/leagues/{id}/draft-prep?season=              — personal board: interest, custom ranks, tier overrides, notes
  PUT  /api/leagues/{id}/draft-prep/order?season=        — {"gsis_ids":[...]}; array position becomes the rank
  PUT  /api/leagues/{id}/draft-prep/{gsisId}?season=     — {interest, custom_rank, custom_tier, note, planned_cost, my_value, my_value_source}; all-empty deletes the row
       interest = +1 target, -1 avoid (null = no opinion; 0 rejected); custom_tier overrides the algorithm's tier (1-20, null = computed); planned_cost = null means "not in the team plan"
  GET  /api/leagues/{id}/draft-values?season=&budget=200&teams=12&format=league|ppr|half|standard&slots=QB:1,RB:2,WR:3,TE:1,FLEX:1,SFLEX:1,K:1,DEF:1,BN:6&scoring=pass_yds:0.04,pass_td:4,...
       — every scoring-dependent setting is overridable; omitted ones fall back to the league's real settings. Response echoes what was used in `settings`. `scoring`, present, replaces `format` entirely and prices every position (not just kickers) from those exact weights.
  GET  /api/leagues/{id}/feed                              — activity rail: pinned thread + recent posts/derived trade+scored-week events
  GET  /api/leagues/{id}/threads?filter=all|unread|mentions|mine&offset=&limit=
  POST /api/leagues/{id}/threads                            — {title?, body, image_url?, attached_gsis_id?, poll_options?, poll_closes_at?, poll_votes_visible?}
  GET  /api/leagues/{id}/threads/{threadId}                 — thread + replies; marks it read as a side effect
  POST /api/leagues/{id}/threads/{threadId}/replies         — {body, image_url?, attached_gsis_id?} (no polls on replies)
  POST /api/leagues/{id}/threads/{threadId}/read             — mark read without opening
  PUT  /api/leagues/{id}/threads/{threadId}/pin              — commissioner only; {pinned}; at most one pinned thread per league
  PUT  /api/leagues/{id}/posts/{postId}                      — author or commissioner; {body}
  DELETE /api/leagues/{id}/posts/{postId}                    — author or commissioner; soft delete
  POST /api/leagues/{id}/posts/{postId}/react                — toggles the caller's "+1"
  POST /api/leagues/{id}/posts/{postId}/vote                 — {option_id}; one vote per poll, revote overwrites
  GET  /api/teams/{id}/roster?stat_type=lastweek|season|today  (or ?week=N)
  GET  /api/teams/{id}/keepers
  POST /api/teams/{id}/keepers/{playerKey}
  DELETE /api/teams/{id}/keepers/{playerKey}
  POST/DELETE /api/teams/{id}/keepers/submit
```
