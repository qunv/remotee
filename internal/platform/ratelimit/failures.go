package ratelimit

import (
	"sync"
	"time"
)

type failureEntry struct {
	failures int
	resetAt  time.Time
}

// FailureLimiter blocks a key after a bounded number of failed attempts in a
// fixed window. It is intentionally process-local: PostgreSQL remains out of
// the hot authentication path while reverse-proxy/network rate limits can be
// layered in front for multi-instance deployments.
type FailureLimiter struct {
	mu          sync.Mutex
	entries     map[string]failureEntry
	limit       int
	window      time.Duration
	lastCleanup time.Time
}

func NewFailureLimiter(limit int, window time.Duration) *FailureLimiter {
	if limit <= 0 {
		limit = 10
	}
	if window <= 0 {
		window = 15 * time.Minute
	}
	return &FailureLimiter{entries: map[string]failureEntry{}, limit: limit, window: window}
}

// Allowed returns whether all supplied keys may attempt the operation and the
// longest retry delay for any blocked key.
func (l *FailureLimiter) Allowed(now time.Time, keys ...string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.cleanupLocked(now)
	allowed := true
	var retryAfter time.Duration
	for _, key := range keys {
		if key == "" {
			continue
		}
		entry, ok := l.entries[key]
		if !ok || !now.Before(entry.resetAt) {
			delete(l.entries, key)
			continue
		}
		if entry.failures >= l.limit {
			allowed = false
			if remaining := entry.resetAt.Sub(now); remaining > retryAfter {
				retryAfter = remaining
			}
		}
	}
	return allowed, retryAfter
}

func (l *FailureLimiter) Failed(now time.Time, keys ...string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.cleanupLocked(now)
	for _, key := range keys {
		if key == "" {
			continue
		}
		entry, ok := l.entries[key]
		if !ok || !now.Before(entry.resetAt) {
			entry = failureEntry{resetAt: now.Add(l.window)}
		}
		entry.failures++
		l.entries[key] = entry
	}
}

func (l *FailureLimiter) Clear(keys ...string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for _, key := range keys {
		delete(l.entries, key)
	}
}

func (l *FailureLimiter) Cleanup(now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.cleanupExpiredLocked(now)
	l.lastCleanup = now
}

func (l *FailureLimiter) cleanupLocked(now time.Time) {
	if l.lastCleanup.IsZero() || now.Sub(l.lastCleanup) >= time.Hour || len(l.entries) > 10_000 {
		l.cleanupExpiredLocked(now)
		l.lastCleanup = now
	}
}

func (l *FailureLimiter) cleanupExpiredLocked(now time.Time) {
	for key, entry := range l.entries {
		if !now.Before(entry.resetAt) {
			delete(l.entries, key)
		}
	}
}
