// rookies.go imports external per-game projections for incoming rookies into
// nba_rookie_projections. Rookies have no DARKO row (DARKO publishes a player only
// after their first game) and no stats history for the comp pipeline, so a published
// outlook is the anchor. Sources rarely publish every scoring category, so the
// missing ones (3PM, turnovers, FT%, and the attempt volumes behind FG%/FT%) are
// estimated here from position-based defaults and flagged in `estimated`.
//
//	go run ./cmd/project-nba -import-rookies cmd/project-nba/testdata/rookies/fadeaway_2026-10-16.json -season 2026
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"
)

type rookieFile struct {
	Source  string `json:"source"`
	Players []struct {
		Name    string   `json:"name"`
		Minutes *float64 `json:"minutes"`
		Pts     float64  `json:"pts"`
		Reb     float64  `json:"reb"`
		Ast     float64  `json:"ast"`
		Stl     float64  `json:"stl"`
		Blk     float64  `json:"blk"`
		FGPct   float64  `json:"fg_pct"`
		FG3Pct  float64  `json:"fg3_pct"`
	} `json:"players"`
}

// Defaults for what sources don't publish. Judgment calls, not fitted.
const (
	rookieDefaultMinutes = 29.0 // when the source states none
	rookieFTAPerPoint    = 0.22 // free-throw attempts per point scored
	rookieTOBase         = 0.4  // turnovers = base + perPoint*pts + perAssist*ast
	rookieTOPerPoint     = 0.08
	rookieTOPerAssist    = 0.25
)

// Three-point attempts per minute and FT% by ESPN's G/F/C position bucket.
var (
	rookie3PAPerMin = map[string]float64{"G": 0.17, "F": 0.11, "C": 0.03}
	rookieFTPct     = map[string]float64{"G": 0.78, "F": 0.74, "C": 0.68}
)

// rookieLine is a projected per-game line with the raw makes/attempts the
// percentage categories need.
type rookieLine struct {
	Minutes, Points, Rebounds, Assists, Steals, Blocks, Turnovers, ThreePM float64
	FGM, FGA, FTM, FTA                                                     float64
	Estimated                                                              []string
}

// estimateRookieLine fills the categories a source doesn't publish. Shooting volume
// is derived so the line is self-consistent: points = 2*FGM + 3PM + FTM.
func estimateRookieLine(pos string, minutes *float64, pts, reb, ast, stl, blk, fgPct, fg3Pct float64) (rookieLine, error) {
	if rate := rookie3PAPerMin[pos]; rate == 0 {
		return rookieLine{}, fmt.Errorf("unsupported position %q", pos)
	}
	if fgPct <= 0 {
		return rookieLine{}, fmt.Errorf("fg_pct must be > 0")
	}
	l := rookieLine{Points: pts, Rebounds: reb, Assists: ast, Steals: stl, Blocks: blk,
		Estimated: []string{"three_pm", "turnovers", "ft_pct", "fga", "fta"}}
	if minutes != nil {
		l.Minutes = *minutes
	} else {
		l.Minutes = rookieDefaultMinutes
		l.Estimated = append(l.Estimated, "minutes")
	}
	fg3a := l.Minutes * rookie3PAPerMin[pos]
	l.ThreePM = fg3a * fg3Pct
	l.FTA = pts * rookieFTAPerPoint
	l.FTM = l.FTA * rookieFTPct[pos]
	l.FGM = (pts - l.ThreePM - l.FTM) / 2
	if l.FGM <= 0 {
		return rookieLine{}, fmt.Errorf("derived non-positive FGM for pts=%.1f", pts)
	}
	l.FGA = l.FGM / fgPct
	l.Turnovers = rookieTOBase + rookieTOPerPoint*pts + rookieTOPerAssist*ast
	return l, nil
}

func importRookies(ctx context.Context, pool *pgxpool.Pool, path string, season int) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	var f rookieFile
	if err := json.Unmarshal(data, &f); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	if f.Source == "" {
		return fmt.Errorf("%s: missing source", path)
	}

	rows, err := pool.Query(ctx, `SELECT espn_id, name, COALESCE(position, '') FROM nba_players WHERE years_exp = 0`)
	if err != nil {
		return err
	}
	type cand struct{ id, pos string }
	idx := map[string][]cand{}
	for rows.Next() {
		var id, name, pos string
		if err := rows.Scan(&id, &name, &pos); err != nil {
			rows.Close()
			return err
		}
		n := normalizePlayerName(name)
		idx[n] = append(idx[n], cand{id, pos})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	var ok, skipped int
	for _, p := range f.Players {
		c := idx[normalizePlayerName(p.Name)]
		if len(c) != 1 {
			log.Printf("  unmatched rookie: %s — %d candidates", p.Name, len(c))
			skipped++
			continue
		}
		l, err := estimateRookieLine(c[0].pos, p.Minutes, p.Pts, p.Reb, p.Ast, p.Stl, p.Blk, p.FGPct, p.FG3Pct)
		if err != nil {
			log.Printf("  skip %s: %v", p.Name, err)
			skipped++
			continue
		}
		_, err = pool.Exec(ctx, `
			INSERT INTO nba_rookie_projections
				(espn_id, season, source, minutes, points, rebounds, assists, steals, blocks, turnovers,
				 three_pm, fgm, fga, ftm, fta, estimated)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
			ON CONFLICT (espn_id, season) DO UPDATE SET
				source = EXCLUDED.source, minutes = EXCLUDED.minutes, points = EXCLUDED.points,
				rebounds = EXCLUDED.rebounds, assists = EXCLUDED.assists, steals = EXCLUDED.steals,
				blocks = EXCLUDED.blocks, turnovers = EXCLUDED.turnovers, three_pm = EXCLUDED.three_pm,
				fgm = EXCLUDED.fgm, fga = EXCLUDED.fga, ftm = EXCLUDED.ftm, fta = EXCLUDED.fta,
				estimated = EXCLUDED.estimated, imported_at = NOW()
		`, c[0].id, season, f.Source, l.Minutes, l.Points, l.Rebounds, l.Assists, l.Steals, l.Blocks,
			l.Turnovers, l.ThreePM, l.FGM, l.FGA, l.FTM, l.FTA, l.Estimated)
		if err != nil {
			return fmt.Errorf("insert %s: %w", p.Name, err)
		}
		ok++
	}
	log.Printf("  imported %d rookie projections (%d skipped)", ok, skipped)
	if ok == 0 {
		return fmt.Errorf("%s: no rookies imported — is nba_players current? (make import-nba ARGS=\"-rosters\")", path)
	}
	return nil
}
