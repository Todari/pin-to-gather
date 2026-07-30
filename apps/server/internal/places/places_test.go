package places_test

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/internal/places/fake"
)

func TestSearchText(t *testing.T) {
	fs := fake.NewServer()
	t.Cleanup(fs.Close)
	fs.Add(places.Place{
		GooglePlaceID: "place-1",
		Name:          "스타벅스 강남점",
		Address:       "서울 강남구 테헤란로 1",
		Lat:           37.5,
		Lng:           127.03,
		Category:      "cafe",
	})

	c := places.New(fs.URL(), "test-api-key")
	results, err := c.SearchText(context.Background(), "강남점")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(results) != 1 {
		t.Fatalf("결과 개수 = %d, want 1", len(results))
	}
	got := results[0]
	if got.GooglePlaceID != "place-1" || got.Name != "스타벅스 강남점" ||
		got.Address != "서울 강남구 테헤란로 1" || got.Category != "cafe" {
		t.Fatalf("파싱 결과 불일치: %+v", got)
	}
	if got.Lat != 37.5 || got.Lng != 127.03 {
		t.Fatalf("좌표 불일치: %+v", got)
	}

	req := fs.LastRequest()
	if req == nil {
		t.Fatal("요청이 기록되지 않음")
	}
	if req.Method != http.MethodPost || req.URL.Path != "/v1/places:searchText" {
		t.Fatalf("요청 라인 불일치: %s %s", req.Method, req.URL.Path)
	}
	if got := req.Header.Get("X-Goog-Api-Key"); got != "test-api-key" {
		t.Fatalf("Api-Key 헤더 = %q", got)
	}
	want := "places.id,places.displayName,places.formattedAddress,places.location,places.primaryType"
	if got := req.Header.Get("X-Goog-FieldMask"); got != want {
		t.Fatalf("FieldMask 헤더 = %q, want %q", got, want)
	}
	if fs.CallCount() != 1 {
		t.Fatalf("호출 횟수 = %d, want 1", fs.CallCount())
	}
}

func TestSearchTextNoMatch(t *testing.T) {
	fs := fake.NewServer()
	t.Cleanup(fs.Close)
	fs.Add(places.Place{GooglePlaceID: "place-1", Name: "스타벅스 강남점"})

	c := places.New(fs.URL(), "test-api-key")
	results, err := c.SearchText(context.Background(), "존재하지않는장소")
	if err != nil {
		t.Fatalf("SearchText 실패: %v", err)
	}
	if len(results) != 0 {
		t.Fatalf("결과 개수 = %d, want 0", len(results))
	}
}

func TestDetails(t *testing.T) {
	fs := fake.NewServer()
	t.Cleanup(fs.Close)
	fs.Add(places.Place{
		GooglePlaceID: "place-2",
		Name:          "이디야 역삼점",
		Address:       "서울 강남구 역삼동",
		Lat:           37.4,
		Lng:           127.02,
		Category:      "cafe",
	})

	c := places.New(fs.URL(), "test-api-key")
	got, err := c.Details(context.Background(), "place-2")
	if err != nil {
		t.Fatalf("Details 실패: %v", err)
	}
	if got.GooglePlaceID != "place-2" || got.Name != "이디야 역삼점" ||
		got.Address != "서울 강남구 역삼동" || got.Category != "cafe" {
		t.Fatalf("파싱 결과 불일치: %+v", got)
	}
	if got.Lat != 37.4 || got.Lng != 127.02 {
		t.Fatalf("좌표 불일치: %+v", got)
	}

	req := fs.LastRequest()
	if req == nil {
		t.Fatal("요청이 기록되지 않음")
	}
	if req.Method != http.MethodGet || req.URL.Path != "/v1/places/place-2" {
		t.Fatalf("요청 라인 불일치: %s %s", req.Method, req.URL.Path)
	}
	want := "id,displayName,formattedAddress,location,primaryType"
	if got := req.Header.Get("X-Goog-FieldMask"); got != want {
		t.Fatalf("FieldMask 헤더 = %q, want %q", got, want)
	}
}

func TestDetailsNotFound(t *testing.T) {
	fs := fake.NewServer()
	t.Cleanup(fs.Close)

	c := places.New(fs.URL(), "test-api-key")
	_, err := c.Details(context.Background(), "missing")
	if !errors.Is(err, places.ErrNotFound) {
		t.Fatalf("err = %v, want ErrNotFound", err)
	}
}
