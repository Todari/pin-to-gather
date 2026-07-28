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
