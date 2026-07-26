package ratelimit

import (
	"testing"
	"time"
)

func TestFailureLimiterBlocksAllKeysAndExpires(t *testing.T) {
	limiter := NewFailureLimiter(2, time.Minute)
	now := time.Unix(1000, 0)
	keys := []string{"ip:127.0.0.1", "user:admin"}
	if allowed, retry := limiter.Allowed(now, keys...); !allowed || retry != 0 {
		t.Fatalf("initial allowed=%v retry=%v", allowed, retry)
	}
	limiter.Failed(now, keys...)
	limiter.Failed(now.Add(time.Second), keys...)
	if allowed, retry := limiter.Allowed(now.Add(2*time.Second), keys...); allowed || retry < 57*time.Second || retry > 59*time.Second {
		t.Fatalf("blocked allowed=%v retry=%v", allowed, retry)
	}
	if allowed, _ := limiter.Allowed(now.Add(61*time.Second), keys...); !allowed {
		t.Fatal("expired entries remained blocked")
	}
}

func TestFailureLimiterClearAndIndependentKeys(t *testing.T) {
	limiter := NewFailureLimiter(1, time.Hour)
	now := time.Now()
	limiter.Failed(now, "user:a")
	if allowed, _ := limiter.Allowed(now, "user:a"); allowed {
		t.Fatal("failed key should be blocked")
	}
	if allowed, _ := limiter.Allowed(now, "user:b"); !allowed {
		t.Fatal("independent key was blocked")
	}
	limiter.Clear("user:a")
	if allowed, _ := limiter.Allowed(now, "user:a"); !allowed {
		t.Fatal("cleared key remained blocked")
	}
}
