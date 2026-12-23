package main

import (
	"math"
	"testing"
)

func TestEstimateRookieLineIsSelfConsistent(t *testing.T) {
	min := 32.0
	l, err := estimateRookieLine("F", &min, 19.2, 6.1, 3.3, 1.1, 0.7, 0.458, 0.329)
	if err != nil {
		t.Fatal(err)
	}
	if got := 2*l.FGM + l.ThreePM + l.FTM; math.Abs(got-19.2) > 1e-9 {
		t.Errorf("2*FGM+3PM+FTM = %.3f, want 19.2", got)
	}
	if got := l.FGM / l.FGA; math.Abs(got-0.458) > 1e-9 {
		t.Errorf("FG%% = %.3f, want 0.458", got)
	}
	for _, f := range l.Estimated {
		if f == "minutes" {
			t.Error("minutes were given; must not be flagged estimated")
		}
	}
}

func TestEstimateRookieLineDefaultsMinutes(t *testing.T) {
	l, err := estimateRookieLine("G", nil, 18.4, 4.2, 3.1, 1.2, 0.4, 0.437, 0.368)
	if err != nil {
		t.Fatal(err)
	}
	if l.Minutes != rookieDefaultMinutes {
		t.Errorf("minutes = %v, want default %v", l.Minutes, rookieDefaultMinutes)
	}
}

func TestEstimateRookieLineRejectsBadInput(t *testing.T) {
	if _, err := estimateRookieLine("", nil, 10, 1, 1, 1, 1, 0.45, 0.3); err == nil {
		t.Error("expected error for unknown position")
	}
	if _, err := estimateRookieLine("G", nil, 10, 1, 1, 1, 1, 0, 0.3); err == nil {
		t.Error("expected error for zero fg_pct")
	}
}
