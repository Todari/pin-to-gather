package identity_test

import (
	"regexp"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/identity"
)

func TestRandom(t *testing.T) {
	nickname, color := identity.Random()
	if nickname == "" {
		t.Fatal("닉네임이 비어 있음")
	}
	if !regexp.MustCompile(`^#[0-9A-F]{6}$`).MatchString(color) {
		t.Fatalf("색상 형식 오류: %s", color)
	}
}
