// Package places는 Google Places API(New)를 호출하는 순수 HTTP 클라이언트다.
// 재시도는 하지 않으며, 캐시는 상위 레이어(httpapi)의 책임이다.
package places

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

// ErrNotFound는 Details 조회에서 Google이 404를 반환할 때의 센티널이다.
var ErrNotFound = errors.New("places: 장소를 찾을 수 없습니다")

const searchFieldMask = "places.id,places.displayName,places.formattedAddress,places.location,places.primaryType"
const detailsFieldMask = "id,displayName,formattedAddress,location,primaryType"

type Place struct {
	GooglePlaceID string
	Name          string
	Address       string
	Lat           float64
	Lng           float64
	Category      string
}

type Client struct {
	baseURL string
	apiKey  string
	http    *http.Client
}

func New(baseURL, apiKey string) *Client {
	return &Client{
		baseURL: baseURL,
		apiKey:  apiKey,
		http:    &http.Client{Timeout: 10 * time.Second},
	}
}

// googlePlace는 Google Places API(New) 응답 파싱용 비공개 구조체다.
type googlePlace struct {
	ID          string `json:"id"`
	DisplayName struct {
		Text string `json:"text"`
	} `json:"displayName"`
	FormattedAddress string `json:"formattedAddress"`
	Location         struct {
		Latitude  float64 `json:"latitude"`
		Longitude float64 `json:"longitude"`
	} `json:"location"`
	PrimaryType string `json:"primaryType"`
}

func (g googlePlace) toPlace() Place {
	return Place{
		GooglePlaceID: g.ID,
		Name:          g.DisplayName.Text,
		Address:       g.FormattedAddress,
		Lat:           g.Location.Latitude,
		Lng:           g.Location.Longitude,
		Category:      g.PrimaryType,
	}
}

func (c *Client) SearchText(ctx context.Context, query string) ([]Place, error) {
	reqBody, err := json.Marshal(struct {
		TextQuery    string `json:"textQuery"`
		LanguageCode string `json:"languageCode"`
	}{TextQuery: query, LanguageCode: "ko"})
	if err != nil {
		return nil, fmt.Errorf("places: 요청 본문 생성 실패: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		c.baseURL+"/v1/places:searchText", bytes.NewReader(reqBody))
	if err != nil {
		return nil, fmt.Errorf("places: 요청 생성 실패: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Goog-Api-Key", c.apiKey)
	req.Header.Set("X-Goog-FieldMask", searchFieldMask)

	res, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("places: searchText 요청 실패: %w", err)
	}
	defer res.Body.Close()

	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("places: searchText 실패 (status %d)", res.StatusCode)
	}

	var parsed struct {
		Places []googlePlace `json:"places"`
	}
	if err := json.NewDecoder(res.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("places: 응답 파싱 실패: %w", err)
	}

	result := make([]Place, 0, len(parsed.Places))
	for _, p := range parsed.Places {
		result = append(result, p.toPlace())
	}
	return result, nil
}

func (c *Client) Details(ctx context.Context, googlePlaceID string) (Place, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		c.baseURL+"/v1/places/"+googlePlaceID+"?languageCode=ko", nil)
	if err != nil {
		return Place{}, fmt.Errorf("places: 요청 생성 실패: %w", err)
	}
	req.Header.Set("X-Goog-Api-Key", c.apiKey)
	req.Header.Set("X-Goog-FieldMask", detailsFieldMask)

	res, err := c.http.Do(req)
	if err != nil {
		return Place{}, fmt.Errorf("places: details 요청 실패: %w", err)
	}
	defer res.Body.Close()

	if res.StatusCode == http.StatusNotFound {
		return Place{}, ErrNotFound
	}
	if res.StatusCode != http.StatusOK {
		return Place{}, fmt.Errorf("places: details 실패 (status %d)", res.StatusCode)
	}

	var gp googlePlace
	if err := json.NewDecoder(res.Body).Decode(&gp); err != nil {
		return Place{}, fmt.Errorf("places: 응답 파싱 실패: %w", err)
	}
	return gp.toPlace(), nil
}
