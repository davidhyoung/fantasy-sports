package handlers

import "testing"

func TestNBAComputeReplacementLevels(t *testing.T) {
	// Two teams, one each of G/F/C, plus UTIL/BN/IR. Values are distinct so
	// the greedy position-blind fill has exactly one answer.
	posGroups := map[string][]float64{
		"G": {10, 9, 8, 7, 6, 5, 4, 3},
		"F": {9.5, 8.5, 7.5, 2.5, 1.5},
		"C": {9.8, 6.5, 5.5, 1},
	}
	cases := []struct {
		name      string
		slots     map[string]int
		threshold map[string]int
		value     map[string]float64
	}{
		{
			// Dedicated: G/F/C claim index 0-1 each. UTIL (2 spots) takes
			// G 8 and F 7.5.
			name:      "starters only",
			slots:     map[string]int{"G": 1, "F": 1, "C": 1, "UTIL": 1},
			threshold: map[string]int{"G": 3, "F": 3, "C": 2},
			value:     map[string]float64{"G": 7, "F": 2.5, "C": 5.5},
		},
		{
			// UTIL takes G 8, F 7.5; BN (4 spots) takes G 7, G 6, C 5.5, G 5;
			// IR (2 spots) takes G 4, G 3. Replacement now sits at the
			// (teams × total roster)th player, not the last starter.
			name:      "bench and IR extend the pool",
			slots:     map[string]int{"G": 1, "F": 1, "C": 1, "UTIL": 1, "BN": 2, "IR": 1},
			threshold: map[string]int{"G": 8, "F": 3, "C": 3},
			value:     map[string]float64{"G": 3, "F": 2.5, "C": 1},
		},
		{
			// More spots than players: every position runs dry, and the
			// replacement value clamps to that position's last player.
			name:      "pool exhausted",
			slots:     map[string]int{"G": 1, "F": 1, "C": 1, "BN": 10},
			threshold: map[string]int{"G": 8, "F": 5, "C": 4},
			value:     map[string]float64{"G": 3, "F": 1.5, "C": 1},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			levels := nbaComputeReplacementLevels(posGroups, tc.slots, 2)
			for _, pos := range nbaPositions {
				got := levels[pos]
				if got.Threshold != tc.threshold[pos] || got.Value != tc.value[pos] {
					t.Errorf("%s = threshold %d value %v, want %d / %v",
						pos, got.Threshold, got.Value, tc.threshold[pos], tc.value[pos])
				}
			}
		})
	}
}
