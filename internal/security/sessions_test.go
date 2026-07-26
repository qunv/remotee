package security

import "testing"

func TestValidSessionID(t *testing.T) {
	for _, value := range []string{
		"123e4567-e89b-12d3-a456-426614174000",
		"ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF",
	} {
		if !validSessionID(value) {
			t.Fatalf("valid session ID rejected: %q", value)
		}
	}
	for _, value := range []string{"", "session-token", "123e4567-e89b-12d3-a456-42661417400z", "123e4567e89b12d3a456426614174000"} {
		if validSessionID(value) {
			t.Fatalf("invalid session ID accepted: %q", value)
		}
	}
}
