// Package places는 네이버 지역검색 API를 호출하는 순수 HTTP 클라이언트다.
// 검색 전용(최대 5건, 자체 장소 ID 없음)이며, 재시도·캐시는 하지 않는다 — 캐시는
// 상위 레이어(httpapi)의 책임이다.
package places

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const searchPath = "/v1/search/local.json"
const displayCount = "5"

type Place struct {
	ExternalPlaceID string
	Name            string
	Address         string
	Lat             float64
	Lng             float64
	Category        string
	Description     string
	NaverURL        string
}

type Client struct {
	baseURL      string
	clientID     string
	clientSecret string
	http         *http.Client
}

func New(baseURL, clientID, clientSecret string) *Client {
	return &Client{
		baseURL:      baseURL,
		clientID:     clientID,
		clientSecret: clientSecret,
		http:         &http.Client{Timeout: 10 * time.Second},
	}
}

// naverItem은 네이버 지역검색 API 응답 아이템 파싱용 비공개 구조체다.
type naverItem struct {
	Title       string `json:"title"`
	Address     string `json:"address"`
	RoadAddress string `json:"roadAddress"`
	Mapx        string `json:"mapx"`
	Mapy        string `json:"mapy"`
	Category    string `json:"category"`
	Description string `json:"description"`
	Link        string `json:"link"`
}

var boldTag = regexp.MustCompile(`</?b>`)

// toPlace는 title의 <b></b> 태그를 제거하고 HTML 엔티티를 언이스케이프하며, roadAddress가
// 비어 있으면 address로 폴백한다. ExternalPlaceID는 이 정규화 이후의 Name+Address로 계산한다
// — 네이버가 장소 자체 ID를 제공하지 않으므로 (이름, 주소) 쌍의 해시를 대체 식별자로 쓴다.
func (it naverItem) toPlace() (Place, error) {
	name := html.UnescapeString(boldTag.ReplaceAllString(it.Title, ""))
	description := html.UnescapeString(boldTag.ReplaceAllString(it.Description, ""))
	address := it.RoadAddress
	if address == "" {
		address = it.Address
	}

	lng, err := parseCoord(it.Mapx)
	if err != nil {
		return Place{}, fmt.Errorf("places: mapx 파싱 실패: %w", err)
	}
	lat, err := parseCoord(it.Mapy)
	if err != nil {
		return Place{}, fmt.Errorf("places: mapy 파싱 실패: %w", err)
	}

	sum := sha256.Sum256([]byte(name + "|" + address))
	return Place{
		ExternalPlaceID: hex.EncodeToString(sum[:]),
		Name:            name,
		Address:         address,
		Lat:             lat,
		Lng:             lng,
		Category:        it.Category,
		Description:     description,
		NaverURL:        sanitizeHTTPURL(it.Link),
	}, nil
}

func sanitizeHTTPURL(value string) string {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return ""
	}
	return parsed.String()
}

// parseCoord는 네이버가 문자열로 내려주는 mapx/mapy(1e7 스케일 정수)를 십진 좌표로 변환한다.
func parseCoord(s string) (float64, error) {
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, err
	}
	return v / 1e7, nil
}

func (c *Client) SearchText(ctx context.Context, query string) ([]Place, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+searchPath, nil)
	if err != nil {
		return nil, fmt.Errorf("places: 요청 생성 실패: %w", err)
	}
	q := url.Values{}
	q.Set("query", query)
	q.Set("display", displayCount)
	req.URL.RawQuery = q.Encode()
	req.Header.Set("X-Naver-Client-Id", c.clientID)
	req.Header.Set("X-Naver-Client-Secret", c.clientSecret)

	res, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("places: 검색 요청 실패: %w", err)
	}
	defer res.Body.Close()

	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("places: 검색 실패 (status %d)", res.StatusCode)
	}

	var parsed struct {
		Items []naverItem `json:"items"`
	}
	if err := json.NewDecoder(res.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("places: 응답 파싱 실패: %w", err)
	}

	result := make([]Place, 0, len(parsed.Items))
	for _, it := range parsed.Items {
		p, err := it.toPlace()
		if err != nil {
			return nil, err
		}
		result = append(result, p)
	}
	return result, nil
}
