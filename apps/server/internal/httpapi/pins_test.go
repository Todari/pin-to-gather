package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Todari/pin-to-gather/apps/server/internal/places"
	"github.com/Todari/pin-to-gather/apps/server/protocol"
)

type pinPayload struct {
	ID               int64                    `json:"id"`
	BoardID          string                   `json:"boardId"`
	Place            placePayload             `json:"place"`
	State            string                   `json:"state"`
	Bucket           string                   `json:"bucket"`
	PlanningCategory string                   `json:"planningCategory"`
	VisitOrder       int32                    `json:"visitOrder"`
	ScheduledDate    *string                  `json:"scheduledDate"`
	CompletedAt      *time.Time               `json:"completedAt"`
	Evaluations      []protocol.PinEvaluation `json:"evaluations"`
	FirstViewedBy    string                   `json:"firstViewedBy"`
	PinnedBy         *string                  `json:"pinnedBy"`
	SavedBy          *protocol.User           `json:"savedBy"`
	PinnedAt         *time.Time               `json:"pinnedAt"`
	FavoriteCount    int64                    `json:"favoriteCount"`
	FavoritedByMe    *bool                    `json:"favoritedByMe"`
	CreatedAt        time.Time                `json:"createdAt"`
}

func patchJSON(t *testing.T, ts *httptest.Server, path, token, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPatch, ts.URL+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func putJSON(t *testing.T, ts *httptest.Server, path, token, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPut, ts.URL+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func deleteReq(t *testing.T, ts *httptest.Server, path, token string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodDelete, ts.URL+path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func listPins(t *testing.T, ts *httptest.Server, boardID, token string) []pinPayload {
	t.Helper()
	res := get(t, ts.URL+"/api/boards/"+boardID+"/pins", token)
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("핀 목록 조회 status = %d, want 200", res.StatusCode)
	}
	var body struct {
		Items []pinPayload `json:"items"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	return body.Items
}

// pinPlaceBody는 POST pins 요청 본문을 조립한다.
func pinPlaceBody(placeID string) string {
	return `{"placeId":"` + placeID + `"}`
}

// (a)(b)(c)(g): 생성 → 멱등 → pinned 전환/복귀 → pinned 상태에서 재-POST해도 유지.
func TestPinLifecycle(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "핀 테스트")

	place := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name:     "핀 카페",
		Address:  "서울 강남구",
		Lat:      37.5,
		Lng:      127.0,
		Category: "cafe",
	})

	// (a) trace 생성
	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("생성 status = %d, want 201", res.StatusCode)
	}
	var pin pinPayload
	if err := json.NewDecoder(res.Body).Decode(&pin); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if pin.State != "trace" {
		t.Fatalf("state = %q, want trace", pin.State)
	}
	if pin.Place.PlaceID != place.PlaceID || pin.Place.Name != "핀 카페" {
		t.Fatalf("place 필드 불일치: %+v", pin.Place)
	}

	items := listPins(t, ts, boardID, me.Token)
	if len(items) != 1 {
		t.Fatalf("핀 개수 = %d, want 1", len(items))
	}
	if items[0].Place.PlaceID != place.PlaceID {
		t.Fatalf("목록 place 불일치: %+v", items[0].Place)
	}

	// (b) 멱등: 같은 장소 재-POST
	res2 := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	if res2.StatusCode != http.StatusCreated {
		t.Fatalf("재-POST status = %d, want 201", res2.StatusCode)
	}
	res2.Body.Close()
	if items := listPins(t, ts, boardID, me.Token); len(items) != 1 {
		t.Fatalf("멱등 후 핀 개수 = %d, want 1", len(items))
	}

	pinIDStr := strconv.FormatInt(pin.ID, 10)

	// (c) pinned 전환
	res3 := patchJSON(t, ts, "/api/pins/"+pinIDStr, me.Token, `{"state":"pinned"}`)
	if res3.StatusCode != http.StatusOK {
		t.Fatalf("전환 status = %d, want 200", res3.StatusCode)
	}
	var pinned pinPayload
	if err := json.NewDecoder(res3.Body).Decode(&pinned); err != nil {
		t.Fatal(err)
	}
	res3.Body.Close()
	if pinned.State != "pinned" || pinned.PinnedBy == nil || *pinned.PinnedBy != me.User.ID || pinned.PinnedAt == nil {
		t.Fatalf("pinned 전환 불일치: %+v", pinned)
	}
	if pinned.SavedBy == nil || pinned.SavedBy.ID != me.User.ID ||
		pinned.SavedBy.Nickname != me.User.Nickname || pinned.SavedBy.Color != me.User.Color {
		t.Fatalf("저장자 프로필 불일치: %+v", pinned.SavedBy)
	}
	if listed := listPins(t, ts, boardID, me.Token); len(listed) != 1 ||
		listed[0].SavedBy == nil || listed[0].SavedBy.ID != me.User.ID {
		t.Fatalf("목록 저장자 프로필 불일치: %+v", listed)
	}

	// trace 복귀 시 pinnedBy/pinnedAt null
	res4 := patchJSON(t, ts, "/api/pins/"+pinIDStr, me.Token, `{"state":"trace"}`)
	if res4.StatusCode != http.StatusOK {
		t.Fatalf("복귀 status = %d, want 200", res4.StatusCode)
	}
	var traced pinPayload
	if err := json.NewDecoder(res4.Body).Decode(&traced); err != nil {
		t.Fatal(err)
	}
	res4.Body.Close()
	if traced.State != "trace" || traced.PinnedBy != nil || traced.PinnedAt != nil {
		t.Fatalf("trace 복귀 불일치: %+v", traced)
	}
	if traced.SavedBy != nil {
		t.Fatalf("trace 복귀 후 저장자 프로필 = %+v, want nil", traced.SavedBy)
	}

	// (g) pinned 상태에서 재-POST(trace upsert)해도 pinned 유지
	res5 := patchJSON(t, ts, "/api/pins/"+pinIDStr, me.Token, `{"state":"pinned"}`)
	res5.Body.Close()
	res6 := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	if res6.StatusCode != http.StatusCreated {
		t.Fatalf("재-POST(pinned 유지) status = %d, want 201", res6.StatusCode)
	}
	var repinned pinPayload
	if err := json.NewDecoder(res6.Body).Decode(&repinned); err != nil {
		t.Fatal(err)
	}
	res6.Body.Close()
	if repinned.State != "pinned" {
		t.Fatalf("재-POST 후 state = %q, want pinned(유지)", repinned.State)
	}
}

// (d): 즐겨찾기 추가/제거와 요청자 상대적 favoritedByMe.
func TestPinFavorite(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	other := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "즐겨찾기 테스트")

	place := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name:     "즐겨찾기 카페",
		Address:  "서울",
		Lat:      37.5,
		Lng:      127.0,
		Category: "cafe",
	})

	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	var pin pinPayload
	if err := json.NewDecoder(res.Body).Decode(&pin); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()

	favPath := "/api/pins/" + strconv.FormatInt(pin.ID, 10) + "/favorite"

	putRes := putJSON(t, ts, favPath, me.Token, "")
	if putRes.StatusCode != http.StatusNoContent {
		t.Fatalf("즐겨찾기 추가 status = %d, want 204", putRes.StatusCode)
	}
	putRes.Body.Close()

	items := listPins(t, ts, boardID, me.Token)
	if len(items) != 1 || items[0].FavoriteCount != 1 || items[0].FavoritedByMe == nil || !*items[0].FavoritedByMe {
		t.Fatalf("즐겨찾기 상태(me) 불일치: %+v", items[0])
	}

	otherItems := listPins(t, ts, boardID, other.Token)
	if len(otherItems) != 1 || otherItems[0].FavoriteCount != 1 ||
		otherItems[0].FavoritedByMe == nil || *otherItems[0].FavoritedByMe {
		t.Fatalf("즐겨찾기 상태(other) 불일치: %+v", otherItems[0])
	}

	delRes := deleteReq(t, ts, favPath, me.Token)
	if delRes.StatusCode != http.StatusNoContent {
		t.Fatalf("즐겨찾기 제거 status = %d, want 204", delRes.StatusCode)
	}
	delRes.Body.Close()

	if items := listPins(t, ts, boardID, me.Token); len(items) != 1 || items[0].FavoriteCount != 0 {
		t.Fatalf("즐겨찾기 제거 후 불일치: %+v", items[0])
	}
}

func TestPinPlanningAndEvaluations(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	other := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "여러 장소 계획")

	// 평가·분류는 보드 멤버만 가능하므로 두 번째 사용자도 한 번 입장시킨다.
	otherConn := dialWS(t, ts, boardID, other.Token)
	readWS(t, otherConn)
	otherConn.Close()

	place := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name: "함께 갈 카페", Address: "서울 성동구", Lat: 37.5, Lng: 127.0, Category: "cafe",
	})
	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	var pin pinPayload
	if err := json.NewDecoder(res.Body).Decode(&pin); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	pinPath := "/api/pins/" + strconv.FormatInt(pin.ID, 10)

	// 자동 흔적은 먼저 보드에 담아야 분류·평가할 수 있다.
	tracePlanning := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"candidate","category":"cafe"}`)
	if tracePlanning.StatusCode != http.StatusConflict {
		t.Fatalf("trace 분류 status = %d, want 409", tracePlanning.StatusCode)
	}
	tracePlanning.Body.Close()

	pinnedRes := patchJSON(t, ts, pinPath, me.Token, `{"state":"pinned"}`)
	pinnedRes.Body.Close()

	planningRes := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"selected","category":"cafe"}`)
	if planningRes.StatusCode != http.StatusOK {
		t.Fatalf("분류 변경 status = %d, want 200", planningRes.StatusCode)
	}
	var planned pinPayload
	if err := json.NewDecoder(planningRes.Body).Decode(&planned); err != nil {
		t.Fatal(err)
	}
	planningRes.Body.Close()
	if planned.Bucket != "selected" || planned.PlanningCategory != "cafe" || planned.VisitOrder != 1 {
		t.Fatalf("분류 변경 불일치: %+v", planned)
	}

	bucketOnly := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"candidate"}`)
	if bucketOnly.StatusCode != http.StatusOK {
		t.Fatalf("그룹 부분 변경 status = %d, want 200", bucketOnly.StatusCode)
	}
	if err := json.NewDecoder(bucketOnly.Body).Decode(&planned); err != nil {
		t.Fatal(err)
	}
	bucketOnly.Body.Close()
	if planned.Bucket != "candidate" || planned.PlanningCategory != "cafe" || planned.VisitOrder != 0 {
		t.Fatalf("그룹 부분 변경이 카테고리를 덮어씀: %+v", planned)
	}

	categoryOnly := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"category":"food"}`)
	if categoryOnly.StatusCode != http.StatusOK {
		t.Fatalf("카테고리 부분 변경 status = %d, want 200", categoryOnly.StatusCode)
	}
	if err := json.NewDecoder(categoryOnly.Body).Decode(&planned); err != nil {
		t.Fatal(err)
	}
	categoryOnly.Body.Close()
	if planned.Bucket != "candidate" || planned.PlanningCategory != "food" {
		t.Fatalf("카테고리 부분 변경이 그룹을 덮어씀: %+v", planned)
	}

	planningRes = patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"selected","category":"cafe"}`)
	planningRes.Body.Close()
	orderRes := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"visitOrder":2}`)
	if orderRes.StatusCode != http.StatusOK {
		t.Fatalf("방문 순서 변경 status = %d, want 200", orderRes.StatusCode)
	}
	if err := json.NewDecoder(orderRes.Body).Decode(&planned); err != nil {
		t.Fatal(err)
	}
	orderRes.Body.Close()
	if planned.VisitOrder != 2 {
		t.Fatalf("방문 순서 = %d, want 2", planned.VisitOrder)
	}

	withoutDates := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"scheduledDate":"2026-08-03"}`)
	if withoutDates.StatusCode != http.StatusConflict {
		t.Fatalf("보드 날짜 전 장소 배정 status = %d, want 409", withoutDates.StatusCode)
	}
	withoutDates.Body.Close()

	boardSchedule := patchJSON(
		t,
		ts,
		"/api/boards/"+boardID+"/schedule",
		me.Token,
		`{"startDate":"2026-08-03","endDate":"2026-08-05"}`,
	)
	if boardSchedule.StatusCode != http.StatusOK {
		t.Fatalf("보드 날짜 저장 status = %d, want 200", boardSchedule.StatusCode)
	}
	boardSchedule.Body.Close()

	scheduleRes := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"scheduledDate":"2026-08-04"}`)
	if scheduleRes.StatusCode != http.StatusOK {
		t.Fatalf("장소 날짜 배정 status = %d, want 200", scheduleRes.StatusCode)
	}
	if err := json.NewDecoder(scheduleRes.Body).Decode(&planned); err != nil {
		t.Fatal(err)
	}
	scheduleRes.Body.Close()
	if planned.ScheduledDate == nil || *planned.ScheduledDate != "2026-08-04" || planned.VisitOrder != 1 {
		t.Fatalf("장소 날짜 배정 불일치: %+v", planned)
	}

	completeRes := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"completed":true}`)
	if completeRes.StatusCode != http.StatusOK {
		t.Fatalf("방문 완료 status = %d, want 200", completeRes.StatusCode)
	}
	if err := json.NewDecoder(completeRes.Body).Decode(&planned); err != nil {
		t.Fatal(err)
	}
	completeRes.Body.Close()
	if planned.CompletedAt == nil {
		t.Fatalf("방문 완료 시각이 필요함: %+v", planned)
	}

	outsideRange := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"scheduledDate":"2026-08-10"}`)
	if outsideRange.StatusCode != http.StatusBadRequest {
		t.Fatalf("기간 밖 날짜 status = %d, want 400", outsideRange.StatusCode)
	}
	outsideRange.Body.Close()

	resetSchedule := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"candidate"}`)
	var resetPlanned pinPayload
	if err := json.NewDecoder(resetSchedule.Body).Decode(&resetPlanned); err != nil {
		t.Fatal(err)
	}
	resetSchedule.Body.Close()
	if resetPlanned.ScheduledDate != nil || resetPlanned.CompletedAt != nil || resetPlanned.VisitOrder != 0 {
		t.Fatalf("갈 곳 해제 시 일정도 지워져야 함: %+v", resetPlanned)
	}
	backToSelected := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"selected"}`)
	backToSelected.Body.Close()
	rescheduled := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"scheduledDate":"2026-08-04","completed":true}`)
	if rescheduled.StatusCode != http.StatusOK {
		t.Fatalf("장소 재배정 status = %d, want 200", rescheduled.StatusCode)
	}
	rescheduled.Body.Close()
	clearBoardSchedule := patchJSON(
		t,
		ts,
		"/api/boards/"+boardID+"/schedule",
		me.Token,
		`{"startDate":"","endDate":""}`,
	)
	if clearBoardSchedule.StatusCode != http.StatusOK {
		t.Fatalf("보드 날짜 지우기 status = %d, want 200", clearBoardSchedule.StatusCode)
	}
	clearBoardSchedule.Body.Close()
	clearedPin := listPins(t, ts, boardID, me.Token)[0]
	if clearedPin.ScheduledDate != nil || clearedPin.CompletedAt != nil || clearedPin.VisitOrder != 0 {
		t.Fatalf("보드 날짜를 지우면 장소 일정도 날짜 미정으로 돌아가야 함: %+v", clearedPin)
	}

	meEvaluation := putJSON(t, ts, pinPath+"/evaluation", me.Token, `{"reaction":"want","note":"꼭 가고 싶어요"}`)
	if meEvaluation.StatusCode != http.StatusOK {
		t.Fatalf("내 평가 status = %d, want 200", meEvaluation.StatusCode)
	}
	meEvaluation.Body.Close()

	otherEvaluation := putJSON(t, ts, pinPath+"/evaluation", other.Token, `{"reaction":"okay","note":"동선이 맞으면 좋아요"}`)
	if otherEvaluation.StatusCode != http.StatusOK {
		t.Fatalf("다른 사용자 평가 status = %d, want 200", otherEvaluation.StatusCode)
	}
	otherEvaluation.Body.Close()

	items := listPins(t, ts, boardID, me.Token)
	if len(items) != 1 || items[0].Bucket != "selected" || items[0].PlanningCategory != "cafe" {
		t.Fatalf("목록의 장소 계획 불일치: %+v", items)
	}
	if len(items[0].Evaluations) != 2 {
		t.Fatalf("평가 수 = %d, want 2: %+v", len(items[0].Evaluations), items[0].Evaluations)
	}
	notes := map[string]string{}
	for _, evaluation := range items[0].Evaluations {
		notes[evaluation.User.ID] = evaluation.Note
	}
	if notes[me.User.ID] != "꼭 가고 싶어요" || notes[other.User.ID] != "동선이 맞으면 좋아요" {
		t.Fatalf("평가 메모 불일치: %+v", notes)
	}

	deleteEvaluation := deleteReq(t, ts, pinPath+"/evaluation", me.Token)
	if deleteEvaluation.StatusCode != http.StatusOK {
		t.Fatalf("평가 삭제 status = %d, want 200", deleteEvaluation.StatusCode)
	}
	deleteEvaluation.Body.Close()
	if got := listPins(t, ts, boardID, me.Token)[0].Evaluations; len(got) != 1 || got[0].User.ID != other.User.ID {
		t.Fatalf("평가 삭제 후 불일치: %+v", got)
	}

	if invalid := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"bucket":"unknown","category":"cafe"}`); invalid.StatusCode != http.StatusBadRequest {
		t.Fatalf("잘못된 그룹 status = %d, want 400", invalid.StatusCode)
	} else {
		invalid.Body.Close()
	}
	if invalid := patchJSON(t, ts, pinPath+"/planning", me.Token, `{}`); invalid.StatusCode != http.StatusBadRequest {
		t.Fatalf("빈 분류 변경 status = %d, want 400", invalid.StatusCode)
	} else {
		invalid.Body.Close()
	}
	if invalid := patchJSON(t, ts, pinPath+"/planning", me.Token, `{"visitOrder":0}`); invalid.StatusCode != http.StatusBadRequest {
		t.Fatalf("잘못된 방문 순서 status = %d, want 400", invalid.StatusCode)
	} else {
		invalid.Body.Close()
	}
	if invalid := putJSON(t, ts, pinPath+"/evaluation", me.Token, `{"reaction":"maybe","note":""}`); invalid.StatusCode != http.StatusBadRequest {
		t.Fatalf("잘못된 평가 status = %d, want 400", invalid.StatusCode)
	} else {
		invalid.Body.Close()
	}
	tooLongBody := `{"reaction":"want","note":"` + strings.Repeat("가", 201) + `"}`
	if invalid := putJSON(t, ts, pinPath+"/evaluation", me.Token, tooLongBody); invalid.StatusCode != http.StatusBadRequest {
		t.Fatalf("긴 평가 메모 status = %d, want 400", invalid.StatusCode)
	} else {
		invalid.Body.Close()
	}
}

// (e): WS 구독자가 pin_upserted(생성·전환)·favorite_changed를 순서대로 수신하고,
// 브로드캐스트 JSON에는 favoritedByMe 키가 없어야 한다.
func TestPinBroadcastsEvents(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	watcher := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "핀 방송")

	place := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name:     "방송 카페",
		Address:  "서울",
		Lat:      37.5,
		Lng:      127.0,
		Category: "cafe",
	})

	conn := dialWS(t, ts, boardID, watcher.Token)
	readWS(t, conn) // welcome 수신 = 접속 완료

	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	var pin pinPayload
	if err := json.NewDecoder(res.Body).Decode(&pin); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()

	typ, data := readWS(t, conn)
	if typ != protocol.TypePinUpserted {
		t.Fatalf("pin_upserted(생성)를 받아야 함: %s", data)
	}
	if strings.Contains(string(data), "favoritedByMe") {
		t.Fatalf("생성 브로드캐스트에 favoritedByMe가 없어야 함: %s", data)
	}
	var created protocol.PinUpserted
	if err := json.Unmarshal(data, &created); err != nil {
		t.Fatal(err)
	}
	if created.Pin.State != "trace" {
		t.Fatalf("생성 브로드캐스트 state = %q, want trace", created.Pin.State)
	}

	pinIDStr := strconv.FormatInt(pin.ID, 10)
	patchRes := patchJSON(t, ts, "/api/pins/"+pinIDStr, me.Token, `{"state":"pinned"}`)
	patchRes.Body.Close()

	typ, data = readWS(t, conn)
	if typ != protocol.TypePinUpserted {
		t.Fatalf("pin_upserted(전환)를 받아야 함: %s", data)
	}
	if strings.Contains(string(data), "favoritedByMe") {
		t.Fatalf("전환 브로드캐스트에 favoritedByMe가 없어야 함: %s", data)
	}
	var transitioned protocol.PinUpserted
	if err := json.Unmarshal(data, &transitioned); err != nil {
		t.Fatal(err)
	}
	if transitioned.Pin.State != "pinned" {
		t.Fatalf("전환 브로드캐스트 state = %q, want pinned", transitioned.Pin.State)
	}

	putRes := putJSON(t, ts, "/api/pins/"+pinIDStr+"/favorite", me.Token, "")
	putRes.Body.Close()

	typ, data = readWS(t, conn)
	if typ != protocol.TypeFavoriteChanged {
		t.Fatalf("favorite_changed를 받아야 함: %s", data)
	}
	var fc protocol.FavoriteChanged
	if err := json.Unmarshal(data, &fc); err != nil {
		t.Fatal(err)
	}
	if fc.PinID != pin.ID || !fc.Favorited || fc.FavoriteCount != 1 {
		t.Fatalf("favorite_changed 불일치: %+v", fc)
	}
}

// (f): 잘못된 state 400, 없는/비정수 pinID 404, 무인증 401.
func TestPinValidation(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "핀 검증")

	place := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name:     "검증 카페",
		Address:  "서울",
		Lat:      37.5,
		Lng:      127.0,
		Category: "cafe",
	})

	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	var pin pinPayload
	if err := json.NewDecoder(res.Body).Decode(&pin); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	pinIDStr := strconv.FormatInt(pin.ID, 10)

	if r := patchJSON(t, ts, "/api/pins/"+pinIDStr, me.Token, `{"state":"archived"}`); r.StatusCode != http.StatusBadRequest {
		t.Fatalf("잘못된 state: status = %d, want 400", r.StatusCode)
	} else {
		r.Body.Close()
	}

	if r := patchJSON(t, ts, "/api/pins/999999", me.Token, `{"state":"pinned"}`); r.StatusCode != http.StatusNotFound {
		t.Fatalf("없는 핀 PATCH: status = %d, want 404", r.StatusCode)
	} else {
		r.Body.Close()
	}
	if r := putJSON(t, ts, "/api/pins/999999/favorite", me.Token, ""); r.StatusCode != http.StatusNotFound {
		t.Fatalf("없는 핀 즐겨찾기: status = %d, want 404", r.StatusCode)
	} else {
		r.Body.Close()
	}
	if r := patchJSON(t, ts, "/api/pins/not-a-number", me.Token, `{"state":"pinned"}`); r.StatusCode != http.StatusNotFound {
		t.Fatalf("비정수 pinID: status = %d, want 404", r.StatusCode)
	} else {
		r.Body.Close()
	}

	if r := postJSON(t, ts, "/api/boards/"+boardID+"/pins", "", pinPlaceBody(place.PlaceID)); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("무인증 POST: status = %d, want 401", r.StatusCode)
	} else {
		r.Body.Close()
	}
	if r := get(t, ts.URL+"/api/boards/"+boardID+"/pins", ""); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("무인증 GET: status = %d, want 401", r.StatusCode)
	} else {
		r.Body.Close()
	}
	if r := patchJSON(t, ts, "/api/pins/"+pinIDStr, "", `{"state":"pinned"}`); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("무인증 PATCH: status = %d, want 401", r.StatusCode)
	} else {
		r.Body.Close()
	}
	if r := putJSON(t, ts, "/api/pins/"+pinIDStr+"/favorite", "", ""); r.StatusCode != http.StatusUnauthorized {
		t.Fatalf("무인증 PUT: status = %d, want 401", r.StatusCode)
	} else {
		r.Body.Close()
	}
}

// 캐시에 없는 장소(검색으로 확보하지 않음)로 POST하면 404여야 한다(캐시 전용 정책).
func TestPinCreateWithoutCachedPlaceReturns404(t *testing.T) {
	ts, _, _ := newPlacesTestServer(t)
	me := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "미캐시 핀 생성")

	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody("never-searched"))
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", res.StatusCode)
	}
	var body struct {
		Error string `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	res.Body.Close()
	if body.Error != "장소를 찾을 수 없습니다. 먼저 검색해주세요" {
		t.Fatalf("에러 메시지 = %q", body.Error)
	}
}

// 보드 UUID를 모르는(=참여한 적 없는) 유저는 실존 pinID를 순회로 알아내도 조작할 수 없어야
// 한다. 핀이 없는 경우와 동일하게 404 "핀을 찾을 수 없습니다"로 응답해 존재 자체를 숨긴다.
func TestPinMutationRequiresBoardMembership(t *testing.T) {
	ts, _, fs := newPlacesTestServer(t)
	me := createUser(t, ts)
	outsider := createUser(t, ts) // 보드 생성도, WS 접속도 하지 않음 = 비멤버
	boardID := createBoard(t, ts, me.Token, "멤버십 검사")

	place := seedPlace(t, ts, me.Token, boardID, fs, places.Place{
		Name:     "멤버십 카페",
		Address:  "서울",
		Lat:      37.5,
		Lng:      127.0,
		Category: "cafe",
	})

	res := postJSON(t, ts, "/api/boards/"+boardID+"/pins", me.Token, pinPlaceBody(place.PlaceID))
	var pin pinPayload
	if err := json.NewDecoder(res.Body).Decode(&pin); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	pinIDStr := strconv.FormatInt(pin.ID, 10)

	assertNotFoundLikeMissingPin := func(t *testing.T, r *http.Response) {
		t.Helper()
		defer r.Body.Close()
		if r.StatusCode != http.StatusNotFound {
			t.Fatalf("status = %d, want 404", r.StatusCode)
		}
		var body struct {
			Error string `json:"error"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if body.Error != "핀을 찾을 수 없습니다" {
			t.Fatalf("에러 메시지 = %q, want 핀을 찾을 수 없습니다 (GetPin의 404와 동일해야 함)", body.Error)
		}
	}

	assertNotFoundLikeMissingPin(t, patchJSON(t, ts, "/api/pins/"+pinIDStr, outsider.Token, `{"state":"pinned"}`))
	assertNotFoundLikeMissingPin(t, putJSON(t, ts, "/api/pins/"+pinIDStr+"/favorite", outsider.Token, ""))
	assertNotFoundLikeMissingPin(t, deleteReq(t, ts, "/api/pins/"+pinIDStr+"/favorite", outsider.Token))

	// 비멤버의 시도가 전부 거부됐으니 핀 상태·favoriteCount는 원래대로여야 한다.
	items := listPins(t, ts, boardID, me.Token)
	if len(items) != 1 || items[0].State != "trace" || items[0].FavoriteCount != 0 {
		t.Fatalf("비멤버 시도 후 핀 상태가 변경됨: %+v", items[0])
	}
}
