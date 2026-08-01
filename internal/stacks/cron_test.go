package stacks

import (
	"testing"
	"time"
)

func TestCronScheduleAliasesAndTimezone(t *testing.T) {
	schedule, err := parseCronSchedule("@daily", "Asia/Bangkok")
	if err != nil {
		t.Fatal(err)
	}
	after := time.Date(2026, 8, 1, 16, 30, 0, 0, time.UTC)
	next, err := schedule.Next(after)
	if err != nil {
		t.Fatal(err)
	}
	want := time.Date(2026, 8, 1, 17, 0, 0, 0, time.UTC)
	if !next.Equal(want) {
		t.Fatalf("next = %s, want %s", next, want)
	}
}

func TestCronDayOfMonthAndWeekdayUseStandardOrSemantics(t *testing.T) {
	schedule, err := parseCronSchedule("0 9 1 * 1", "UTC")
	if err != nil {
		t.Fatal(err)
	}
	mondayNotFirst := time.Date(2026, 8, 3, 9, 0, 0, 0, time.UTC)
	firstNotMonday := time.Date(2026, 9, 1, 9, 0, 0, 0, time.UTC)
	if !schedule.matches(mondayNotFirst) {
		t.Fatal("weekday match should satisfy cron when day-of-month is also restricted")
	}
	if !schedule.matches(firstNotMonday) {
		t.Fatal("day-of-month match should satisfy cron when weekday is also restricted")
	}
}

func TestCronRejectsInvalidFields(t *testing.T) {
	for _, expression := range []string{"* * * *", "60 * * * *", "*/0 * * * *", "* * * 13 *"} {
		if _, err := parseCronSchedule(expression, "UTC"); err == nil {
			t.Fatalf("expected invalid cron: %q", expression)
		}
	}
	if _, err := parseCronSchedule("* * * * *", "Not/AZone"); err == nil {
		t.Fatal("expected invalid timezone")
	}
}
