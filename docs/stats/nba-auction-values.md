# NBA Auction Values and Consensus Pricing

> **Status: implemented (October 2026)** in `internal/handlers/nba_draft_values.go`
> (`GetNBADraftValues`/`attachNBAConsensusValues`). The consensus side is a *derived*
> value today, same caveat as [auction-values.md](auction-values.md)'s NFL version.

## Problem it solves

Same two problems [auction-values.md](auction-values.md) describes for NFL — turning a
projection into a dollar price, and comparing that price to what the external market
implies — but native NBA leagues had **no auction economics at all** until this: no
"points" analog to price off of, and no way to say "what should I pay for X" in a
12-team $200 category league.

## Why this isn't a straight port of the NFL formula

NFL prices off fantasy *points*, a single number every league agrees on once the
pointing system is fixed. NBA category leagues don't have that — value is a **z-score
sum across up to 9 roto categories**, and *which categories count is a per-league
setting* (`league_settings.scoring` is a `{category: 0|1}` inclusion map — see
`docs/reference/native-leagues.md`'s "Native NBA leagues" section). A league that turns off `turnovers` or
`ft_pct` genuinely values players differently, so the dollar board has to be recomputed
per-league, not read off a single universal number the way NFL's PPR/half/standard
totals are. This is why `GetNBADraftValues` can't just read the stored
`nba_projections.our_rank` (always all 9 categories, equally weighted) — it recomputes
the z-score sum itself, restricted to the categories `league_settings.scoring` actually
turns on.

Roster positions are the other structural difference: NFL's roster slots are a rich,
configurable vocabulary (`QB/RB/WR/TE/FLEX/SFLEX/K/DEF`) parsed through Yahoo-style
flex-eligibility strings (`ranking.ParseFlexEligible`). NBA's are a fixed 3-bucket
vocabulary — `G/F/C` plus a position-blind `UTIL` — ESPN's own taxonomy, the sole data
source (verified against real roster data: `nba_players.position` only ever holds
`G`, `F`, `C`, nothing finer). Forcing that through NFL's flex parser (which maps
`Q`/`W`/`R`/`T` abbreviations, not `G`/`F`/`C`) would have meant touching shared NFL
ranking code for an unrelated sport, so NBA's replacement-level math
(`nbaComputeReplacementLevels`) is a small bespoke function instead — same
dedicated-slots-claim-directly, pooled-slot-claims-by-value algorithm, just written
for exactly three positions.

## Technique

### Our value: league-category z-score sum → VOR → compressed, budget-reserved share

```
included(cat)      = league_settings.scoring[cat] != 0
z(p, cat)           = (stat(p, cat) − poolMean[cat]) / poolStdev[cat]   // turnovers negated
fantasyValue(p)      = Σ z(p, cat) over cat where included(cat)
```

`fantasyValue` is NBA's "points" analog — everything downstream is the same math
[auction-values.md](auction-values.md) documents for NFL, with `fantasyValue` standing
in for `points`:

```
replacement[pos]  = fantasyValue of the player at index dedicated_slots[pos] × teams + shared_claims[pos]
                    in that position, sorted by fantasyValue descending
                    (shared_claims = UTIL + BN + IR spots, filled position-blind by value)
VOR(p)            = max(0, fantasyValue(p) − replacement[pos(p)])
rosterSpots        = teams × Σ(G, F, C, UTIL, BN, IR slot counts)
surplus            = teams × budget − rosterSpots
compressedVOR(p)   = VOR(p) ^ 0.75
auction(p)         = max(1, round( 1 + compressedVOR(p) / ΣcompressedVOR × surplus ))
```

**UTIL pooling.** Dedicated `G`/`F`/`C` slots claim their top `count × teams` players
directly. `UTIL` slots then pool whichever `G`/`F`/`C` candidates are still unclaimed,
greedily claiming whichever position's next-best player has the higher `fantasyValue`
— the same "let the actual best players claim shared spots" idea NFL's flex pooling
uses (`ranking.ComputeReplacementLevels`), just fixed to exactly three positions
instead of parsed from a roster-slot string. Verified on a real 12-team/$200/9-category
league (`UTIL: 2`): the two UTIL slots per team (24 league-wide) split 16 to `G`, 4 to
`F`, 4 to `C` based on that league's actual player values — a different league's talent
distribution would split differently, which is the point.

**Bench and IR count toward replacement (fixed October 2026).** After UTIL, every `BN`
and `IR` spot is filled the same position-blind greedy way, so replacement sits at
roughly the `teams × Σslots`th player — the same population the `$1`-per-spot reserve
below is taken for. Originally replacement used starting slots only (G/F/C + UTIL),
which in a 12-team league with 7 starters + 3 BN + 1 IR split the *entire* surplus among
the top ~84 players while the reserve still assumed 132 drafted: the board ran
$102 → ~$7 and then fell straight to $1 for every bench-caliber player, with nothing at
$2–6. Real auctions in that league pay roughly $64 at #1, $42 at #10, $20 at #45, $10
at #75, $6 at #100 — value runs through the bench. NFL's `draft_values.go` still uses a
starters-only threshold; this is NBA-specific. Tiers use the (now full-roster) threshold
directly as their draftable range rather than NFL's starters × 1.5.

**No age multiplier.** NFL's auction value applies an age-based draft multiplier
(`internal/aging`, NFL-specific prime-years curves). There's no NBA equivalent in this
codebase, so NBA auction values skip this step entirely rather than force-fit an
NFL-shaped aging curve onto a different sport.

**Compression exponent.** Reuses NFL's empirically-tuned `0.75` as a starting point —
unvalidated against real NBA auction-room behavior (no backtest against real auction
results yet). With bench-inclusive replacement, the real local league (12 teams, $200,
all 9 categories, 11 roster spots) prices #1/#10/#45/#75/#100 at $66/$34/$21/$15/$10
against observed ~$64/$42/$20/$10/$6 — the top and middle land, but the curve is a bit
flatter than the room (low at #10, high past #75), which a larger exponent would
steepen. Not changed without a backtest.

### Consensus value: our curve, the market's rank — joined through our own position

```
pos_rank(p, source) = RANK() OVER (PARTITION BY source, nba_players.position ORDER BY value ASC)
consensus_rank(p)    = median over sources of pos_rank(p, source)
consensus_auction(p) = auction(our player whose position_rank == round(consensus_rank(p)))
```

This looks like NFL's `loadConsensusValues`, but with one deliberate difference: the
`RANK()` partitions on **`nba_players.position` joined in at query time**, not the raw
`position` text column stored on `nba_consensus_rankings` itself. NFL's version
partitions on the stored column directly because NFL's position vocabulary
(QB/RB/WR/TE) is standard across every outlet that publishes rankings. NBA outlets
publish `PG/SG/SF/PF/C` — a 5-way split — while this app's own vocabulary is the
ESPN-taxonomy 3-bucket `G/F/C` scheme. Partitioning on the raw text would fragment
ranks into incompatible buckets (and in practice the stored column is empty on every
imported row today — none of the five source JSON snapshots populated it). Joining to
our own canonical position fixes both problems at once.

Imported real $ values (`metric_type = 'auction'`) take precedence when present, same
generic path and `12-team/$200` reference-pool rescale NFL's `marketBudgetPool`
convention uses (`nbaMarketBudgetPool`) — nothing publishes these yet (no real external
NBA $-auction data has been imported, matching NFL's own current state), but the schema
and import path (`nba_consensus_rankings.metric_type` is plain `TEXT`) already accept
them without a migration.

## Worked example

A real local native NBA league (EuroLeagueAllStars, 12 teams, $200, all 9 categories
on), read live from `GET /api/leagues/{id}/draft-values-nba?season=2026`:

| Player | Pos | Our rank | Our $ | Cons $ | Edge |
|---|---|---|---|---|---|
| Victor Wembanyama | F | 1 | $66 | $66 | $0 |
| Nikola Jokic | C | 2 | $61 | $61 | $0 |
| Kawhi Leonard | F | 3 | $47 | $29 | **+$18** |
| Shai Gilgeous-Alexander | G | 4 | $46 | $46 | $0 |
| Cooper Flagg | F | 5 | $46 | $37 | **+$9** |
| Luka Doncic | G | 6 | $37 | $37 | $0 |

(DARKO source, after the October 2026 bench-inclusive replacement fix.) Where our rank
and the market's agree, the derived consensus lands exactly on our number — the curve
is shared, only the rank differs. Leonard and Flagg are where the two disagree: we'd
pay $9–18 more than the market's ranking implies, a bargain if our model is right about
their category profile, a mistake if the market's caution (age/injury history for
Leonard, a one-season track record for Flagg) is the one to trust.

**Category sensitivity, same league, `?scoring=points:1,rebounds:1,assists:1,` (all
else `0`):** the #1 overall player changes from Wembanyama to Jokic — his elite
points/rebounds/assists profile outranks Wembanyama's blocks-heavy one once steals,
blocks, turnovers, threes, and both shooting percentages stop counting. This is the
concrete proof the league-category requirement actually works, not just the inclusion
flags being read and ignored.

## Assumptions

- Same "the market's ranking and ours measure the same thing" assumption
  [auction-values.md](auction-values.md) states for NFL — both this league's category
  set and the market's (whatever it is) are assumed roto/category-shaped, not points.
- A position rank maps to a price, same caveat as NFL — reading our curve at the
  market's *derived* position rank assumes we and the market disagree about *who* is
  the best center, not about what the best center is worth.
- **The derived position rank is doubly indirect for NBA**: it comes from an *overall*
  consensus number (NBA sources publish overall category-league rankings, not
  position-split ones — see [nba-consensus-rankings.md](nba-consensus-rankings.md)),
  turned into a position-relative ordinal only by sorting players of the same position
  by that overall number. This is a reasonable adaptation, not the real thing an outlet
  that actually published position ranks would give.
- Consensus coverage is partial (the 592-row source snapshot covers a few hundred
  players, not the full pool) — uncovered players show `null`/`—`, never `$0`.
- Auction value is a valuation, not a bid — same caveat as NFL.

## When it applies in this codebase

- `backend/internal/handlers/nba_draft_values.go` — `GetNBADraftValues` computes our
  value and attaches consensus; `attachNBAConsensusValues` implements both the
  imported and derived consensus paths; `nbaComputeReplacementLevels` is the bespoke
  G/F/C/UTIL replacement-level function.
- `backend/cmd/project-nba/consensus.go` — `importConsensusRankings` is where
  `metric_type = 'auction'` rows would arrive (schema-ready, not populated).
- `frontend/src/pages/league-detail/components/NBAAuctionValues.tsx` — the Auction $
  view in `NativeDraftPrepTabNBA.tsx`.

## How to validate it's working

- **Identity check:** with no consensus rows for a season, every consensus column is
  `null` and `auction_value` is unaffected.
- **Budget-pool check:** summing `auction_value` over the top `Σslots × teams` players
  (the ones who'd actually fill a roster spot) lands within a few dollars of
  `teams × budget` — $2,401 vs. a $2,400 pool in the worked-example league above.
- **No-cliff check:** in that league exactly `Σslots × teams` (132) players price above
  $1, with a continuous run through $2–6 at the bottom; if only ~`starters × teams` clear
  $1 and nothing sits at $2–6, replacement has regressed to starters-only.
  Summing the *whole* evaluated pool (hundreds of $1-floor players who'd never
  actually be drafted) overshoots, same documented NFL caveat.
- **Category-sensitivity check:** changing `?scoring=` measurably reorders the board
  (see the worked example above) — if it didn't, the league-category requirement
  wouldn't actually be wired in.

## Tradeoffs

Same list [auction-values.md](auction-values.md) gives for NFL applies here —
not a market-clearing price, `edge` only as good as the (doubly-derived, for NBA)
rank matching, single-source coverage uncorroborated, the 0.75 compression exponent
unvalidated for this sport specifically. Additionally:

- **No age multiplier** — NFL's draft-value age curve doesn't exist for NBA in this
  codebase; a 38-year-old and a 23-year-old with the same projected stat line price
  identically here, which a real drafter wouldn't do.
- **The derived consensus position rank is an extra step removed from reality** for
  NBA specifically (see Assumptions) — NFL's version reads a rank the source actually
  published at that position; NBA's is inferred from an overall number.

## References

- [auction-values.md](auction-values.md) — the NFL original this adapts; most of the
  underlying VOR/compression/consensus reasoning is shared and not repeated here.
- [nba-consensus-rankings.md](nba-consensus-rankings.md) — the external source catalog
  and why NBA rankings come overall, not position-split.
- [nba-projection-algorithm.md](nba-projection-algorithm.md) — where `nba_projections`'
  per-category values (the input to this doc's z-score sum) come from.


## Projection source: DARKO (October 2026)

`GET .../draft-values-nba?source=darko|comps` — DARKO is the default; `comps` runs the original
comp-based `nba_projections` path (raw-percentage FG%/FT%, whole projected pool for z-scores).
Both stay supported so they can be compared.

Auction values no longer price off the homegrown comp-based `nba_projections`; they use
[DARKO](https://darko.app) per-player forward projections (`nba_darko_projections`).
`fantasyValue` and everything downstream (replacement levels, VOR, compression, tiers,
consensus) is unchanged — only the per-game stat line feeding the z-scores differs.

- **Per-game conversion:** `possessions = pace × minutes / 48`; each per-100 rate × possessions / 100.
  3PM = `fg3a_100 × fg3_pct`; rebounds = `orb_100 + drb_100`.
- **Percentage categories:** valued as makes above a league-average shooter on the same
  attempts (`fgm − leagueFG% × fga`), not the raw percentage — a 60% shooter on 2 attempts
  must not outrank a 52% shooter on 15. The league rate is pooled over the draftable pool.
- **Z-score population:** the draftable pool (top `teams × (G+F+C+UTIL+BN)` by projected
  minutes), not every projected player, so deep-bench bodies don't inflate each stdev.
- **Playing-time guards:** DARKO's snapshot can carry end-of-season rest/tanking minutes
  (a deep-bench player projected at 35 mpg). `x_minutes` is averaged with last season's actual
  mpg when the player has ≥20 games, capped at 34 (28 without a sample); pace is clamped to
  [92, 98]. These are judgment calls — not backtested.
- **Known gaps:** no games-played/injury projection (rates only); the snapshot predates the
  2026-27 season (dataset as of 2026-06-03) so offseason moves aren't reflected; call-ups have
  no blend partner; rookies have no row at all (next section).
- **Refresh:** re-pull the snapshot via the DARKO tools, write the `{columns, rows}` JSON,
  `make project-nba ARGS="-import-darko f.json -season 2026"`.

## Rookies: a published outlook (October 2026)

DARKO has no row for a player until their first game, and the comp pipeline needs a stats
history, so incoming rookies had no price. On the `darko` source, `GetNBADraftValues` adds
players from `nba_rookie_projections` (migration 000042) who have no DARKO row for the season,
tagged `projection_source: "external"`. They enter the same z-score pool, replacement level and
pricing as everyone else. `?source=comps` doesn't include them.

- **Source:** Fadeaway World's per-game lines for the top 15 rookies, captured 2026-10-16 in
  `backend/cmd/project-nba/testdata/rookies/fadeaway_2026-10-16.json`. Later picks are unpriced.
- **Estimated inputs** (listed per row in `estimated` and shown on the board), because the source
  doesn't publish them. Judgment calls, not fitted (`cmd/project-nba/rookies.go`):

  | Input | Estimate |
  |---|---|
  | 3PM | minutes × 3PA per minute (G 0.17, F 0.11, C 0.03) × published 3P% |
  | FTA | 0.22 × points |
  | FT% | G .780, F .740, C .680 |
  | Turnovers | 0.4 + 0.08 × points + 0.25 × assists |
  | FGA | (points − 3PM − FTM) / 2 / published FG% |
  | Minutes | 29 when the source gives none (Darryn Peterson) |

- **Not guarded like DARKO rows:** the outlook's minutes are used as published, without the
  blend or caps above.
- **Matching:** by name among `nba_players` with `years_exp = 0`, so rosters must be current
  (`make import-nba ARGS="-rosters"`). Unmatched names are logged and skipped; the import fails
  if nobody matches.
- **Import:** `make project-nba ARGS="-import-rookies cmd/project-nba/testdata/rookies/fadeaway_2026-10-16.json -season 2026"`.
  Safe to run again.
