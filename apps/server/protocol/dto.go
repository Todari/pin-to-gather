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
	StartDate *string       `json:"startDate,omitempty"`
	EndDate   *string       `json:"endDate,omitempty"`
	CreatedAt time.Time     `json:"createdAt" tstype:"string"`
	UpdatedAt time.Time     `json:"updatedAt" tstype:"string"`
	Members   []BoardMember `json:"members"`
}

type Place struct {
	PlaceID     string `json:"placeId"`
	Name        string `json:"name"`
	Address     string `json:"address"`
	Location    LatLng `json:"location"`
	Category    string `json:"category"`
	Description string `json:"description,omitempty"`
	NaverURL    string `json:"naverUrl,omitempty"`
}

type PinEvaluation struct {
	User      User      `json:"user"`
	Reaction  string    `json:"reaction" tstype:"'want' | 'okay' | 'pass'"`
	Note      string    `json:"note"`
	UpdatedAt time.Time `json:"updatedAt" tstype:"string"`
}

// Pin의 FavoritedByMe는 요청자 기준으로 REST 응답에만 채워진다(뷰어 상대적 필드).
// Hub 브로드캐스트(PinUpserted 등)에는 요청자 개념이 없으므로 생략(nil, omitempty)한다.
type Pin struct {
	ID                int64           `json:"id"`
	BoardID           string          `json:"boardId"`
	Place             Place           `json:"place"`
	State             string          `json:"state" tstype:"'trace' | 'pinned'"`
	Bucket            string          `json:"bucket" tstype:"'inbox' | 'candidate' | 'selected' | 'later' | 'excluded'"`
	PlanningCategory  string          `json:"planningCategory" tstype:"'food' | 'cafe' | 'drink' | 'activity' | 'stay' | 'other'"`
	PlanningUpdatedBy *string         `json:"planningUpdatedBy,omitempty"`
	PlanningUpdatedAt *time.Time      `json:"planningUpdatedAt,omitempty" tstype:"string"`
	VisitOrder        int32           `json:"visitOrder"`
	ScheduledDate     *string         `json:"scheduledDate,omitempty"`
	CompletedAt       *time.Time      `json:"completedAt,omitempty" tstype:"string"`
	Evaluations       []PinEvaluation `json:"evaluations"`
	FirstViewedBy     string          `json:"firstViewedBy"`
	PinnedBy          *string         `json:"pinnedBy,omitempty"`
	SavedBy           *User           `json:"savedBy,omitempty"`
	PinnedAt          *time.Time      `json:"pinnedAt,omitempty" tstype:"string"`
	FavoriteCount     int64           `json:"favoriteCount"`
	FavoritedByMe     *bool           `json:"favoritedByMe,omitempty"`
	CreatedAt         time.Time       `json:"createdAt" tstype:"string"`
}

type CreateBoardRequest struct {
	Title string `json:"title"`
}

type UpdateBoardScheduleRequest struct {
	StartDate string `json:"startDate"`
	EndDate   string `json:"endDate"`
}

type UpsertPinRequest struct {
	PlaceID string `json:"placeId"`
}

type SetPinStateRequest struct {
	State string `json:"state" tstype:"'trace' | 'pinned'"`
}

type SetPinPlanningRequest struct {
	Bucket        *string `json:"bucket,omitempty" tstype:"'inbox' | 'candidate' | 'selected' | 'later' | 'excluded'"`
	Category      *string `json:"category,omitempty" tstype:"'food' | 'cafe' | 'drink' | 'activity' | 'stay' | 'other'"`
	VisitOrder    *int32  `json:"visitOrder,omitempty"`
	ScheduledDate *string `json:"scheduledDate,omitempty"`
	Completed     *bool   `json:"completed,omitempty"`
}

type UpsertPinEvaluationRequest struct {
	Reaction string `json:"reaction" tstype:"'want' | 'okay' | 'pass'"`
	Note     string `json:"note"`
}
