package auth_test

import (
	"bytes"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/auth"
)

func TestGenerateToken(t *testing.T) {
	token1, hash1, err := auth.GenerateToken()
	if err != nil {
		t.Fatal(err)
	}
	token2, _, _ := auth.GenerateToken()

	if token1 == "" || token1 == token2 {
		t.Fatal("토큰은 매번 달라야 한다")
	}
	if !bytes.Equal(hash1, auth.HashToken(token1)) {
		t.Fatal("HashToken(token)은 발급 시 해시와 같아야 한다")
	}
	if len(auth.HashToken(token1)) != 32 {
		t.Fatal("sha256 해시는 32바이트")
	}
}
