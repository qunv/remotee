package stacks

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

type cronSchedule struct {
	minutes         map[int]struct{}
	hours           map[int]struct{}
	days            map[int]struct{}
	months          map[int]struct{}
	weekdays        map[int]struct{}
	dayWildcard     bool
	weekdayWildcard bool
	location        *time.Location
}

func parseCronSchedule(expression, timezone string) (cronSchedule, error) {
	expression = strings.TrimSpace(expression)
	switch expression {
	case "@hourly":
		expression = "0 * * * *"
	case "@daily", "@midnight":
		expression = "0 0 * * *"
	case "@weekly":
		expression = "0 0 * * 0"
	case "@monthly":
		expression = "0 0 1 * *"
	}
	parts := strings.Fields(expression)
	if len(parts) != 5 {
		return cronSchedule{}, fmt.Errorf("cron expression must contain five fields")
	}
	location, err := time.LoadLocation(strings.TrimSpace(timezone))
	if err != nil {
		return cronSchedule{}, fmt.Errorf("invalid timezone: %w", err)
	}
	minutes, err := parseCronField(parts[0], 0, 59, false)
	if err != nil {
		return cronSchedule{}, fmt.Errorf("minute field: %w", err)
	}
	hours, err := parseCronField(parts[1], 0, 23, false)
	if err != nil {
		return cronSchedule{}, fmt.Errorf("hour field: %w", err)
	}
	days, err := parseCronField(parts[2], 1, 31, false)
	if err != nil {
		return cronSchedule{}, fmt.Errorf("day field: %w", err)
	}
	months, err := parseCronField(parts[3], 1, 12, false)
	if err != nil {
		return cronSchedule{}, fmt.Errorf("month field: %w", err)
	}
	weekdays, err := parseCronField(parts[4], 0, 7, true)
	if err != nil {
		return cronSchedule{}, fmt.Errorf("weekday field: %w", err)
	}
	return cronSchedule{
		minutes: minutes, hours: hours, days: days, months: months, weekdays: weekdays,
		dayWildcard: parts[2] == "*", weekdayWildcard: parts[4] == "*", location: location,
	}, nil
}

func parseCronField(value string, minimum, maximum int, weekday bool) (map[int]struct{}, error) {
	result := map[int]struct{}{}
	for _, component := range strings.Split(value, ",") {
		component = strings.TrimSpace(component)
		if component == "" {
			return nil, fmt.Errorf("empty component")
		}
		base, stepText, hasStep := strings.Cut(component, "/")
		step := 1
		if hasStep {
			parsed, err := strconv.Atoi(stepText)
			if err != nil || parsed <= 0 {
				return nil, fmt.Errorf("invalid step %q", stepText)
			}
			step = parsed
		}
		start, end := minimum, maximum
		switch {
		case base == "*":
		case strings.Contains(base, "-"):
			left, right, ok := strings.Cut(base, "-")
			if !ok {
				return nil, fmt.Errorf("invalid range %q", base)
			}
			var err error
			start, err = strconv.Atoi(left)
			if err != nil {
				return nil, fmt.Errorf("invalid range start")
			}
			end, err = strconv.Atoi(right)
			if err != nil {
				return nil, fmt.Errorf("invalid range end")
			}
		default:
			parsed, err := strconv.Atoi(base)
			if err != nil {
				return nil, fmt.Errorf("invalid value %q", base)
			}
			start, end = parsed, parsed
		}
		if start < minimum || end > maximum || start > end {
			return nil, fmt.Errorf("value outside %d-%d", minimum, maximum)
		}
		for current := start; current <= end; current += step {
			normalized := current
			if weekday && normalized == 7 {
				normalized = 0
			}
			result[normalized] = struct{}{}
		}
	}
	if len(result) == 0 {
		return nil, fmt.Errorf("field selects no values")
	}
	return result, nil
}

func (schedule cronSchedule) Next(after time.Time) (time.Time, error) {
	candidate := after.In(schedule.location).Truncate(time.Minute).Add(time.Minute)
	limit := candidate.AddDate(2, 0, 0)
	for candidate.Before(limit) {
		if schedule.matches(candidate) {
			return candidate.UTC(), nil
		}
		candidate = candidate.Add(time.Minute)
	}
	return time.Time{}, fmt.Errorf("cron expression has no match within two years")
}

func (schedule cronSchedule) matches(value time.Time) bool {
	_, minuteOK := schedule.minutes[value.Minute()]
	_, hourOK := schedule.hours[value.Hour()]
	_, dayOK := schedule.days[value.Day()]
	_, monthOK := schedule.months[int(value.Month())]
	_, weekdayOK := schedule.weekdays[int(value.Weekday())]
	dateOK := false
	switch {
	case schedule.dayWildcard && schedule.weekdayWildcard:
		dateOK = true
	case schedule.dayWildcard:
		dateOK = weekdayOK
	case schedule.weekdayWildcard:
		dateOK = dayOK
	default:
		dateOK = dayOK || weekdayOK
	}
	return minuteOK && hourOK && monthOK && dateOK
}
