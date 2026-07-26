package chat

import (
	"sort"
	"sync"
	"time"
)

const typingLifetime = 7 * time.Second

type typingEntry struct {
	displayName string
	expiresAt   time.Time
}

type typingUser struct {
	ID          int64  `json:"id"`
	DisplayName string `json:"displayName"`
}

type typingStore struct {
	mu             sync.Mutex
	byConversation map[int64]map[int64]typingEntry
}

func newTypingStore() *typingStore {
	return &typingStore{byConversation: make(map[int64]map[int64]typingEntry)}
}

func (s *typingStore) update(conversationID, userID int64, displayName string, typing bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	s.prune(now)
	if !typing {
		users := s.byConversation[conversationID]
		delete(users, userID)
		if len(users) == 0 {
			delete(s.byConversation, conversationID)
		}
		return
	}
	users := s.byConversation[conversationID]
	if users == nil {
		users = make(map[int64]typingEntry)
		s.byConversation[conversationID] = users
	}
	users[userID] = typingEntry{displayName: displayName, expiresAt: now.Add(typingLifetime)}
}

func (s *typingStore) users(conversationID, viewerID int64) []typingUser {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.prune(time.Now())
	entries := s.byConversation[conversationID]
	users := make([]typingUser, 0, len(entries))
	for userID, entry := range entries {
		if userID != viewerID {
			users = append(users, typingUser{ID: userID, DisplayName: entry.displayName})
		}
	}
	sort.Slice(users, func(i, j int) bool {
		if users[i].DisplayName == users[j].DisplayName {
			return users[i].ID < users[j].ID
		}
		return users[i].DisplayName < users[j].DisplayName
	})
	return users
}

func (s *typingStore) prune(now time.Time) {
	for conversationID, users := range s.byConversation {
		for userID, entry := range users {
			if !entry.expiresAt.After(now) {
				delete(users, userID)
			}
		}
		if len(users) == 0 {
			delete(s.byConversation, conversationID)
		}
	}
}
