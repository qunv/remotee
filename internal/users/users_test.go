package users

import (
	"encoding/json"
	"reflect"
	"sort"
	"testing"

	"github.com/qunv/server-manager/remotee/internal/access"
)

func TestProfileViewMatchesLegacyContract(t *testing.T) {
	value := profileView(User{
		ID: 1, Username: "admin", DisplayName: "Administrator", Role: access.RoleAdmin,
		Active: true, Status: "active", SiteKeys: []string{"site-a"},
		DateOfBirth: "2000-01-01", Hometown: "Hanoi", Description: "About", Education: "School",
		CreatedAt: "created", UpdatedAt: "updated", FriendshipStatus: "self", FriendshipRequestID: 0,
		AvatarURL: "/avatar", CoverURL: "/cover",
	})
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var object map[string]any
	if err := json.Unmarshal(data, &object); err != nil {
		t.Fatal(err)
	}
	got := make([]string, 0, len(object))
	for key := range object {
		got = append(got, key)
	}
	sort.Strings(got)
	want := []string{"avatarUrl", "coverUrl", "createdAt", "dateOfBirth", "description", "displayName", "education", "friendshipRequestId", "friendshipStatus", "hometown", "id", "role", "updatedAt", "username"}
	sort.Strings(want)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("profile keys = %v, want %v", got, want)
	}
	for _, forbidden := range []string{"active", "status", "siteKeys"} {
		if _, exists := object[forbidden]; exists {
			t.Fatalf("profile unexpectedly contains %q", forbidden)
		}
	}
}
