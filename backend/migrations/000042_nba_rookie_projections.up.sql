-- External per-game projections for incoming rookies, who have no DARKO row and no
-- stats history for the comp pipeline. Loaded by cmd/project-nba -import-rookies;
-- GetNBADraftValues (darko source) prices these alongside DARKO's pool.
-- `estimated` lists the fields the published source didn't give and the importer
-- filled from position-based defaults (see cmd/project-nba/rookies.go).
CREATE TABLE nba_rookie_projections (
    espn_id     TEXT NOT NULL REFERENCES nba_players(espn_id),
    season      INTEGER NOT NULL,
    source      TEXT NOT NULL,
    minutes     NUMERIC(5,2) NOT NULL,
    points      NUMERIC(6,3) NOT NULL,
    rebounds    NUMERIC(6,3) NOT NULL,
    assists     NUMERIC(6,3) NOT NULL,
    steals      NUMERIC(6,3) NOT NULL,
    blocks      NUMERIC(6,3) NOT NULL,
    turnovers   NUMERIC(6,3) NOT NULL,
    three_pm    NUMERIC(6,3) NOT NULL,
    fgm         NUMERIC(6,3) NOT NULL,
    fga         NUMERIC(6,3) NOT NULL,
    ftm         NUMERIC(6,3) NOT NULL,
    fta         NUMERIC(6,3) NOT NULL,
    estimated   TEXT[] NOT NULL DEFAULT '{}',
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (espn_id, season)
);
