package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type boardPayload struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	StartDate *string `json:"startDate"`
	EndDate   *string `json:"endDate"`
	Members   []struct {
		ID       string `json:"id"`
		Nickname string `json:"nickname"`
	} `json:"members"`
}

func TestBoardScheduleValidationAndClearing(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)
	outsider := createUser(t, ts)
	boardID := createBoard(t, ts, me.Token, "부산 2박 3일")

	schedulePath := "/api/boards/" + boardID + "/schedule"
	res := patchJSON(t, ts, schedulePath, me.Token, `{"startDate":"2026-08-03","endDate":"2026-08-05"}`)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("일정 저장 status = %d, want 200", res.StatusCode)
	}
	var scheduled boardPayload
	if err := json.NewDecoder(res.Body).Decode(&scheduled); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if scheduled.StartDate == nil || *scheduled.StartDate != "2026-08-03" ||
		scheduled.EndDate == nil || *scheduled.EndDate != "2026-08-05" {
		t.Fatalf("저장된 일정 불일치: %+v", scheduled)
	}

	for name, body := range map[string]string{
		"한쪽 날짜만 입력": `{"startDate":"2026-08-03","endDate":""}`,
		"종료일이 빠름":   `{"startDate":"2026-08-05","endDate":"2026-08-03"}`,
		"31일 초과":    `{"startDate":"2026-08-01","endDate":"2026-09-02"}`,
	} {
		t.Run(name, func(t *testing.T) {
			got := patchJSON(t, ts, schedulePath, me.Token, body)
			defer got.Body.Close()
			if got.StatusCode != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400", got.StatusCode)
			}
		})
	}

	forbidden := patchJSON(t, ts, schedulePath, outsider.Token, `{"startDate":"","endDate":""}`)
	if forbidden.StatusCode != http.StatusForbidden {
		t.Fatalf("비멤버 일정 변경 status = %d, want 403", forbidden.StatusCode)
	}
	forbidden.Body.Close()

	cleared := patchJSON(t, ts, schedulePath, me.Token, `{"startDate":"","endDate":""}`)
	if cleared.StatusCode != http.StatusOK {
		t.Fatalf("일정 지우기 status = %d, want 200", cleared.StatusCode)
	}
	var clearedBoard boardPayload
	if err := json.NewDecoder(cleared.Body).Decode(&clearedBoard); err != nil {
		t.Fatal(err)
	}
	cleared.Body.Close()
	if clearedBoard.StartDate != nil || clearedBoard.EndDate != nil {
		t.Fatalf("일정이 지워져야 함: %+v", clearedBoard)
	}
}

func postJSON(t *testing.T, ts *httptest.Server, path, token, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, ts.URL+path, strings.NewReader(body))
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

func TestCreateAndGetBoard(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	res := postJSON(t, ts, "/api/boards", me.Token, `{"title":"이천 여행"}`)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("생성 status = %d, want 201", res.StatusCode)
	}
	var created boardPayload
	_ = json.NewDecoder(res.Body).Decode(&created)
	res.Body.Close()

	got := get(t, ts.URL+"/api/boards/"+created.ID, me.Token)
	if got.StatusCode != http.StatusOK {
		t.Fatalf("조회 status = %d, want 200", got.StatusCode)
	}
	var fetched boardPayload
	_ = json.NewDecoder(got.Body).Decode(&fetched)
	got.Body.Close()

	if fetched.Title != "이천 여행" {
		t.Fatalf("title = %q", fetched.Title)
	}
	if len(fetched.Members) != 1 || fetched.Members[0].ID != me.User.ID {
		t.Fatalf("생성자가 멤버여야 함: %+v", fetched.Members)
	}
}

func TestBoardValidation(t *testing.T) {
	ts := newTestServer(t)
	me := createUser(t, ts)

	if res := postJSON(t, ts, "/api/boards", "", `{"title":"x"}`); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("무인증 생성: status = %d, want 401", res.StatusCode)
	}
	if res := postJSON(t, ts, "/api/boards", me.Token, `{"title":""}`); res.StatusCode != http.StatusBadRequest {
		t.Fatalf("빈 제목: status = %d, want 400", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/boards/not-a-uuid", me.Token); res.StatusCode != http.StatusNotFound {
		t.Fatalf("잘못된 uuid: status = %d, want 404", res.StatusCode)
	}
	if res := get(t, ts.URL+"/api/boards/00000000-0000-0000-0000-000000000000", me.Token); res.StatusCode != http.StatusNotFound {
		t.Fatalf("없는 보드: status = %d, want 404", res.StatusCode)
	}
}
