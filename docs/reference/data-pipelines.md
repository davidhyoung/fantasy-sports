# Data import, projections and grades

_Current state only. Moved from `CLAUDE.md` on 2026-12-22, wording unchanged, so "above" and
"below" may point to a section that now lives in another file in this folder._

## Commands (`cd backend`)

```bash
make import-nfl    # import nflverse data (default: 2020-2024)
make import-nfl ARGS="-from 2015 -to 2024"       # custom year range
make import-nfl ARGS="-rosters-only"              # just player metadata
make import-nfl ARGS="-stats-only"                # just weekly stats
make import-nba ARGS="-rosters"                              # sync nba_players from ESPN's 30 team rosters
make import-nba ARGS="-stats -from 2026-10-01 -to 2026-10-10" # backfill real nba_player_stats for a date range
make project-nba ARGS="-project -season 2026"                 # batch-project every eligible NBA player
make project-nba ARGS="-import-consensus f.json -season 2026" # import external NBA rankings/ADP
make project-nba ARGS="-import-darko f.json -season 2026"         # DARKO snapshot behind NBA auction values
make project-nba ARGS="-import-darko-extras f.json -season 2026"  # attach DARKO comps/trend to those rows
make project-nba ARGS="-import-rookies cmd/project-nba/testdata/rookies/fadeaway_2026-10-16.json -season 2026" # rookies DARKO doesn't cover (run -rosters first)
make project-nba ARGS="-consensus-diff -season 2026"           # diff our NBA rank vs. consensus
make project-nba ARGS="-backtest -from 2010 -to 2025"           # backtest NBA projections across history
make project-nba ARGS="-autotune -from 2010 -to 2025 -train-to 2020" # tune + validate, saves nba_projection_config.json
make project-nba ARGS="-import-nba-salaries f.json -league-id 58 -season 2025" # import one league's historical keeper salaries
make project-nfl ARGS="-profiles"                # build player season profiles (run after import)
make project-nfl ARGS="-project -season 2025"    # compute comp-based projections
make project-nfl ARGS="-grades"                  # compute real-life player grades (0-100)
make project-nfl ARGS="-all -season 2025"        # profiles + grades + projections
make backtest-nfl ARGS="-from 2015 -to 2024"     # backtest projections across historical seasons
make project-nfl ARGS="-cohort-bias -from 2015 -to 2024 -min-base-ppg 8"   # SIGNED bias by cohort + projection level
make autotune-nfl ARGS="-from 2015 -to 2024 -train-to 2021"  # auto-tune weights, saves projection_config.json
make project-nfl ARGS="-import-consensus f.json -season 2026" # load external rankings/ADP (see docs/stats/consensus-ensemble.md)
make project-nfl ARGS="-import-notes f.json -season 2026"     # load situational news (injuries, camp battles, etc.)
make project-nfl ARGS="-consensus-diff -season 2026 -format ppr" # diff our projection rank vs consensus (non-mutating)
```

## How they work

- **nflverse data import:** `cmd/import/` downloads roster + player_stats CSVs from nflverse GitHub releases, idempotent upserts into `nfl_players`/`nfl_player_stats`. Default range 2020–2024, data available from 1999. `nfl_players.team` is normalized through `teamAliases` for franchises whose abbreviation varies across import vintages without the team relocating (ARI/AZ/ARZ, BAL/BLT, CLE/CLV, HOU/HST) — deliberately excludes real relocation history (SD→LAC, OAK→LV, STL→LA).
- **Comp-based projections:** `cmd/projections/main.go`. Step 1 (`-profiles`) aggregates `nfl_player_stats` into SOS-adjusted, Bayesian-shrunk (`shrinkage.go`), z-scored per-player-season profiles. Step 2 (`-project`) blends the target's base season with the immediately preceding one (`recency_blend.go`), finds similar historical players (weighted Euclidean distance over dimension groups: passing/rushing/receiving/value/physical/context/grade), applies their post-match growth (weighted by similarity²), shrunk toward an age/position baseline when comps are scarce. Comps that washed out contribute zero growth (survivorship guard); zero-comp players regress halfway to position mean. Output includes an outcome distribution (`_stdev/_p10/_p50/_p90`). Draft capital only used for players with < 3 years experience. See `docs/projection-algorithm.md` + `docs/algorithm-review.md` + `docs/stats/`.
  - **Short-season shrinkage** (`short_season_shrinkage.go`): a base season with no prior season to blend against (e.g. an injury-shortened rookie debut) regresses its production fields (fpts, yards, TDs, receptions) and z-scores toward the position-group mean, weighted by `games_played/17`; usage/opportunity counts stay untouched. Full seasons are a no-op.
  - **Rookie projections** (`rookies.go`): incoming rookies have no profile to grow, so `computeRookieProjections` comps them against historical rookies at the same position via a Gaussian kernel on draft slot (σ=40 picks; UDFA pinned past the last pick), using comps' own rookie-season output directly. `ConfDataQuality` pinned to 0. Requires the current season's roster already imported for `entry_year`/`draft_number`.
  - **Consensus divergence** (diagnostic, non-mutating): `cmd/projections/consensus.go` imports external rankings/ADP + situational notes from curated JSON, computes gap vs. **median** external rank/ADP **within position group** into `nfl_projection_divergences`. Only standard/half_ppr/ppr are diffable. See `docs/stats/consensus-ensemble.md` and `docs/algorithm-review.md` §6.
  - **Calibration:** `cmd/projections/calibration.go` scales projected quantities by a per-position factor (`projection_config.json`), currently seeded **uniform at 0.884**. A uniform factor cancels out of VOR/auction math, so it only scales displayed points, not ranks/prices. See `docs/algorithm-review.md` §7.8.
  - **Cohort bias** (`-cohort-bias`): reports signed projection bias by base-season trend + projected level (unlike backtest's unsigned RMSE/MAE). `TargetBlendDecayUp` stays at 0 — the measured bias is a uniform over-projection, not a breakout-regression artifact. See `docs/algorithm-review.md` §7.7.
  - **Projection config:** `cmd/projections/backtest.go` defines `projConfig`, read from `projection_config.json` if present. `-autotune` does coordinate ascent maximizing per-game Spearman rank correlation, keeping the tuned config only if it beats defaults on held-out seasons. `-backtest` stores metrics in `nfl_backtest_results` (`eval_basis` 'total'/'per_game' + quantile calibration coverage).
- **Player Grades:** three-layer separation — Player Grade (real-life quality, 0–100 percentile, `cmd/projections/grades.go`, position-specific sub-score weights), Stat Projections (comp-based), Fantasy League Value (VORP/z-scores). `overall_grade_z` feeds into comp-matching similarity (weight 1.25); grade YoY trend applies a bounded ±5% adjustment to projected stats.
