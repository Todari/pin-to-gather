// Package protocol은 WS 메시지의 정본이다. TS 타입은 tygo로 생성된다:
// pnpm --filter server generate  →  packages/protocol/src/generated.ts
package protocol

// 메시지 타입 상수. 와이어의 type 필드 값 — 문자열 리터럴 직접 사용 금지.
const (
	TypeViewport   = "viewport"
	TypeCursor     = "cursor"
	TypeWelcome    = "welcome"
	TypeUserJoined = "user_joined"
	TypeUserLeft   = "user_left"
)

// Envelope는 수신 메시지의 타입 판별에만 쓴다.
type Envelope struct {
	Type string `json:"type"`
}

type LatLng struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

type Bounds struct {
	MinLat float64 `json:"minLat"`
	MinLng float64 `json:"minLng"`
	MaxLat float64 `json:"maxLat"`
	MaxLng float64 `json:"maxLng"`
}

type User struct {
	ID       string `json:"id"`
	Nickname string `json:"nickname"`
	Color    string `json:"color"`
}

// ---- Client → Server ----

type ViewportIn struct {
	Type   string  `json:"type" tstype:"'viewport'"`
	Bounds Bounds  `json:"bounds"`
	Zoom   float64 `json:"zoom"`
}

type CursorIn struct {
	Type string `json:"type" tstype:"'cursor'"`
	Pos  LatLng `json:"pos"`
}

// ---- Server → Client ----

type ViewportOut struct {
	Type   string  `json:"type" tstype:"'viewport'"`
	UserID string  `json:"userId"`
	Bounds Bounds  `json:"bounds"`
	Zoom   float64 `json:"zoom"`
}

type CursorOut struct {
	Type   string `json:"type" tstype:"'cursor'"`
	UserID string `json:"userId"`
	Pos    LatLng `json:"pos"`
}

type UserJoined struct {
	Type string `json:"type" tstype:"'user_joined'"`
	User User   `json:"user"`
}

type UserLeft struct {
	Type   string `json:"type" tstype:"'user_left'"`
	UserID string `json:"userId"`
}

type ViewportState struct {
	Bounds Bounds  `json:"bounds"`
	Zoom   float64 `json:"zoom"`
}

type PresenceEntry struct {
	User     User           `json:"user"`
	Viewport *ViewportState `json:"viewport,omitempty"`
	Cursor   *LatLng        `json:"cursor,omitempty"`
}

type Welcome struct {
	Type         string          `json:"type" tstype:"'welcome'"`
	Self         User            `json:"self"`
	Participants []PresenceEntry `json:"participants"`
}
