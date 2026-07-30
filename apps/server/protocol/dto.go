package protocol

import "time"

// REST API 응답 DTO — Go가 정본, tygo로 TS 타입 생성 (스펙: WS 메시지·API DTO 단일 소스).
// 시간 필드는 RFC3339 문자열로 마샬되므로 TS에선 string이다.

type CreateUserResponse struct {
	User  User   `json:"user"`
	Token string `json:"token"`
}

type BoardMember struct {
	ID         string    `json:"id"`
	Nickname   string    `json:"nickname"`
	Color      string    `json:"color"`
	JoinedAt   time.Time `json:"joinedAt" tstype:"string"`
	LastSeenAt time.Time `json:"lastSeenAt" tstype:"string"`
}

type Board struct {
	ID        string        `json:"id"`
	Title     string        `json:"title"`
	CreatedAt time.Time     `json:"createdAt" tstype:"string"`
	UpdatedAt time.Time     `json:"updatedAt" tstype:"string"`
	Members   []BoardMember `json:"members"`
}

type Place struct {
	GooglePlaceID string `json:"googlePlaceId"`
	Name          string `json:"name"`
	Address       string `json:"address"`
	Location      LatLng `json:"location"`
	Category      string `json:"category"`
}

// Pin의 FavoritedByMe는 요청자 기준으로 REST 응답에만 채워진다(뷰어 상대적 필드).
// Hub 브로드캐스트(PinUpserted 등)에는 요청자 개념이 없으므로 생략(nil, omitempty)한다.
type Pin struct {
	ID            int64      `json:"id"`
	BoardID       string     `json:"boardId"`
	Place         Place      `json:"place"`
	State         string     `json:"state" tstype:"'trace' | 'pinned'"`
	FirstViewedBy string     `json:"firstViewedBy"`
	PinnedBy      *string    `json:"pinnedBy,omitempty"`
	PinnedAt      *time.Time `json:"pinnedAt,omitempty" tstype:"string"`
	FavoriteCount int64      `json:"favoriteCount"`
	FavoritedByMe *bool      `json:"favoritedByMe,omitempty"`
	CreatedAt     time.Time  `json:"createdAt" tstype:"string"`
}

type CreateBoardRequest struct {
	Title string `json:"title"`
}

type UpsertPinRequest struct {
	GooglePlaceID string `json:"googlePlaceId"`
}

type SetPinStateRequest struct {
	State string `json:"state" tstype:"'trace' | 'pinned'"`
}
