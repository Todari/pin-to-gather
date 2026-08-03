# 핀투게더 리빌드 설계

2026-07-28 · 브레인스토밍을 통해 확정한 v1 재구현 설계.

## 개요

핀투게더는 "지도 위의 피그마"다. 여러 사용자가 하나의 보드(지도)에 링크로 접속해,
서로가 어디를 보고 있는지·무엇을 검색하는지 실시간으로 보면서 여행·모임 장소를 함께
정한다. 실시간 co-presence(동시 접속의 가치)와 핀·즐겨찾기(비동기로 쌓이는 자산)의
조합이 핵심이다.

기존 코드는 MVP 초기 단계에서 멈췄고(2025-03), 실시간 로직 재설계가 필요해 갈아엎는다.
재사용하는 것: `packages/ui` 디자인 시스템, Turborepo 구조. 버리는 것: `apps/web` 구현,
`apps/landing`(빈 껍데기), `apps/docs`(스토리북 — 필요해지면 복원), 기존 Go 서버
스켈레톤(별도 레포는 아카이브).

## 확정된 제품 결정

| 결정 | 선택 | 근거 |
|---|---|---|
| 사용자 식별 | 익명 게스트 + 나중에 계정 연결 가능한 구조 | 링크만으로 즉시 참여(마찰 최소). 스키마는 계정 승격을 열어둠 |
| 지도·검색 | 네이버 풀세트: NCP Web Dynamic Map(지도) + 네이버 지역검색 API(검색), 국내 전용 | 2026-07-30 변경 — 구글은 카드 등록 필수라 배제, 기존 NCP 키 보유. 지역검색은 카드 불요 무료(일 25k). 제약: 결과 최대 5건·고유 ID 없음(서버가 title+roadAddress 해시로 생성) |
| 핀 생명주기 | 자동 흔적(trace) → 명시적 핀(pinned) → 즐겨찾기(⭐) | "남이 봤던 곳"이 자연스럽게 쌓이면서 노이즈는 단계로 구분 |
| Presence 범위 | 뷰포트 + 커서 + 참여자 + 검색 활동 | 피그마 수준 co-presence가 차별점 |
| 프로젝트 목표 | 기술 학습·포트폴리오 | 실시간 인프라(WS 허브·프로토콜)를 직접 설계·구현 |
| 백엔드 | Go 직접 구현 | Go 동시성 모델(goroutine/channel hub) 학습 |

v1에서 명시적으로 뺀 것: 소셜 로그인, 흔적 삭제·만료, 핀 열람자 전원 기록(pin_views),
일정(itinerary)·AI 추천, 다중 서버 노드. 모두 확장 경로만 열어둔다(마지막 절 참조).

### 2026-07-31 장소 결정 보드 확장

제품의 결정을 “가장 인기 있는 장소 하나를 선택”하는 투표로 제한하지 않는다. 사용자는 여러
장소를 보드에 담고 각각을 `수집함(inbox)`, `유력 후보(candidate)`, `갈 곳(selected)`,
`다음 기회(later)`, `제외(excluded)`로 그룹화한다. 식사·카페·술·놀거리·숙소·기타 방문
카테고리는 그룹과 독립적으로 지정한다.

참여자는 각 장소에 `가고 싶어요(want)`, `괜찮아요(okay)`, `이번엔 어려워요(pass)` 중 하나와
200자 이내 메모를 남긴다. 그룹·카테고리·평가 변경은 기존 영속 상태 원칙대로 REST에서
처리하고, 커밋된 전체 핀 스냅샷을 `pin_upserted`로 브로드캐스트한다. `trace/pinned`는 각각
자동 탐색 흔적과 보드에 담긴 장소라는 기존 생명주기로 유지한다.

## 아키텍처

```
pin-to-gather/  (Turborepo + pnpm 모노레포)
├── apps/
│   ├── web/        # Next.js 15 (App Router) — 새로 작성
│   └── server/     # Go — chi(HTTP) + gorilla/websocket + sqlc/pgx + Postgres
├── packages/
│   ├── ui/         # 기존 디자인 시스템 재사용
│   ├── protocol/   # WS 메시지·API DTO의 TS 타입 — Go 구조체에서 tygo로 자동 생성
│   ├── eslint-config/
│   └── typescript-config/
```

- **프로토콜 단일 소스**: `apps/server/protocol/*.go`의 구조체가 정본이고,
  [tygo](https://github.com/gzuidhof/tygo)로 `packages/protocol` TS 타입을 생성한다.
  양쪽 수동 정의(기존 좌표 스왑 버그의 근본 원인)를 구조적으로 제거한다.
- **네이버 키 분리**: 기존 AI NAVER API 지도 Client ID(ncpClientId)는 프론트(도메인 제한), 지역검색
  Client ID/Secret(developers.naver.com)은 서버 전용. 검색 호출은 반드시 서버 프록시를
  거친다(쿼터 보호 + 검색 활동 기록 지점).
- **배포**: web은 Vercel(`pintogather.todari.dev`), server+Postgres는
  `todari-consolidated` EC2의 Docker Compose로 운영한다. EC2의 Nginx가
  `api.pintogather.todari.dev` TLS 종료와 API·WebSocket 프록시를 담당한다.
  WebSocket은 서버에 직결(`wss://`), Vercel을 거치지 않는다.
- **백엔드 프레임워크**: Gin 대신 chi. 표준 `net/http`에 가까워 언어·표준 라이브러리
  학습에 유리하다. DB는 ORM 없이 sqlc(타입 안전 쿼리 생성) + goose(마이그레이션).

## 데이터 모델 (Postgres)

```
users          — 익명 게스트. id(uuid), nickname, color, token_hash, created_at
boards         — 보드. id(uuid), title, created_at, updated_at
board_members  — 참여 이력. (board_id, user_id) PK, joined_at, last_seen_at
places         — 외부 장소 캐시. id, external_place_id(unique, title+roadAddress 해시), name, address,
                 lat, lng, category, fetched_at
pins           — 보드×장소 상태. id, board_id, place_id, state(trace|pinned),
                 bucket, planning_category, first_viewed_by, pinned_by?, pinned_at?,
                 (board_id, place_id) unique
pin_evaluations — 장소별 참여자 평가. (pin_id, user_id) PK, reaction, note, updated_at
favorites      — 유저별 스타. (pin_id, user_id) PK, created_at
search_logs    — 검색 기록. id, board_id, user_id, query, created_at
```

### 핀 생명주기

1. 검색 결과에서 장소 상세 열람 → `pins`에 `state='trace'` upsert (자동 흔적).
   최초 열람자를 `first_viewed_by`에 기록.
2. "핀 꽂기" → `state='pinned'`, `pinned_by`/`pinned_at` 기록.
3. ⭐ → `favorites`에 (pin_id, user_id) 추가. 토글로 해제.
4. 핀 해제는 `pinned → trace` 되돌리기. 흔적 자체의 삭제·만료는 없다.

지도 표현: 흔적=반투명 마커, 핀=실선 마커, 즐겨찾기=⭐ 배지. "핀만 보기" 필터 제공.

### 정책·보안 노트

- **캐시 정책 (네이버, 2026-07-30 개정)**: 지역검색에는 단건 재조회 API가 없으므로
  장소는 검색 시 upsert되는 스냅샷이다. 별도 만료·재조회 없음. `GET /api/places/{id}`는
  캐시 전용이며, 핀 생성도 검색을 거쳐 캐시된 장소만 가능하다(실사용 동선과 일치).
- **익명 인증**: 유저 생성 시 서버가 토큰 발급(`token_hash`만 저장). REST는 Authorization
  헤더로, WS는 서브프로토콜로 토큰을 받아 본인 확인 — userId 사칭만 막는 최소 수준.
- **계정 승격 경로**: 추후 `auth_identities(user_id, provider, provider_uid)` 테이블만
  추가하면 기존 핀·즐겨찾기가 계정에 귀속된다. v1에서는 만들지 않는다.

## 실시간 프로토콜

**대원칙: 영속 상태는 REST, 휘발 상태는 WebSocket.** 핀·즐겨찾기·검색은 HTTP로
처리하고 서버가 커밋 후 WS로 브로드캐스트한다. 클라이언트가 WS로 직접 보내는 것은
뷰포트·커서뿐이다. (피그마류처럼 뮤테이션까지 WS로 보내는 것은 오프라인 편집·CRDT가
필요할 때의 이야기로, v1에는 과하다.)

접속: `wss://…/ws/boards/{boardUuid}` — 토큰은 쿼리스트링이 아니라
**Sec-WebSocket-Protocol 서브프로토콜**로 전달한다(쿼리스트링은 서버·프록시 로그에 토큰이
남으므로 배제. 2026-07-28 결정). 클라이언트는 `pintogather.v1`과 `pintogather-token.<token>`
두 서브프로토콜을 제시하고, 서버는 토큰을 검증한 뒤 `pintogather.v1`을 선택해 응답한다.

좌표는 항상 `{lat, lng}` 명명 필드로 표현한다. 배열·순서 의존 금지.

| 방향 | 타입 | 내용 | 빈도 |
|---|---|---|---|
| C→S | `viewport` | bounds(minLat/minLng/maxLat/maxLng) + zoom | 클라 스로틀 250ms |
| C→S | `cursor` | lat, lng | 클라 스로틀 50ms |
| S→C | `welcome` | 내 정보 + 참여자 목록 + presence 스냅샷 | 접속 시 1회 |
| S→C | `user_joined` / `user_left` | 입퇴장 | — |
| S→C | `viewport` / `cursor` | userId 붙여 릴레이 | — |
| S→C | `search_activity` | userId + query | 검색 REST 처리 시 발행 |
| S→C | `pin_upserted` / `favorite_changed` | 변경된 핀/즐겨찾기 | REST 커밋 후 발행 |

### Go 허브 설계

```
HubManager ── map[boardID]*Hub. 첫 접속 시 생성, 마지막 퇴장 후 유예시간 지나면 종료
Hub        ── 보드 하나의 room. register/unregister/broadcast 채널을 가진 단일
              goroutine이 참여자 맵과 presence 상태를 소유 (mutex 없음 — 채널로만 접근)
Client     ── 접속당 readPump/writePump goroutine 2개 + 버퍼드 send 채널.
              송신 버퍼가 가득 찬 느린 클라이언트는 연결을 끊는다
```

- **presence 스냅샷**: 허브가 유저별 최신 뷰포트·커서만 메모리에 유지. 신규 접속자는
  `welcome` 한 번으로 현재 상태를 복원한다. 메시지 누적 배열은 없다.
- **유령 세션 정리**: 서버 30초 간격 ping, 60초 pong 미응답 시 연결 해제 →
  `user_left` 브로드캐스트.
- **멀티 탭**: 같은 유저의 연결이 여러 개면 마지막 연결이 끊길 때만 퇴장 처리.
- **서버 측 방어**: 메시지 타입별 단순 rate limit. graceful shutdown 시 허브 드레인.

## REST API

```
POST   /api/users                     게스트 생성 → user + token
POST   /api/boards                    보드 생성
GET    /api/boards/{uuid}             보드 + 참여자
GET    /api/boards/{uuid}/pins        핀 목록 (즐겨찾기 수·내 즐겨찾기 여부 포함)
POST   /api/boards/{uuid}/pins        장소 상세 열람 → trace upsert
PATCH  /api/pins/{id}                 trace ↔ pinned 전환
PATCH  /api/pins/{id}/planning        후보 그룹·방문 카테고리 변경
PUT    /api/pins/{id}/evaluation      내 평가·메모 생성/갱신
DELETE /api/pins/{id}/evaluation      내 평가·메모 삭제
PUT    /api/pins/{id}/favorite        즐겨찾기 추가
DELETE /api/pins/{id}/favorite        즐겨찾기 해제
GET    /api/boards/{uuid}/search?q=   네이버 지역검색 프록시 + search_logs 기록 + search_activity 발행
GET    /api/places/{placeId}          장소 상세 (캐시 전용 — 검색을 거친 장소만 존재)
```

없는 boardUuid 접근은 404로 처리한다(기존 코드는 아무 uuid나 지도가 떴다).

## 프론트엔드

페이지는 2개: `/`(보드 생성 + 최근 방문 보드 목록·localStorage),
`/[boardUuid]`(전면 지도 + 오버레이).

지도는 NCP Web Dynamic Map(네이버 지도 JS v3). React 통합 방식은 Plan 3에서 확정한다
(기존 `renderToString` 핵 제거).

상태 관리는 성격별로 분리:

- **TanStack Query** — 영속 데이터(보드·핀·즐겨찾기). WS 알림(`pin_upserted` 등)을
  받으면 쿼리 캐시를 직접 갱신.
- **zustand** — presence 스토어(참여자·뷰포트·커서·검색 활동). 고빈도 갱신이므로
  셀렉터로 리렌더 범위를 좁힌다.

```
BoardPage
├── useBoardSocket        # 연결·재연결(지수 백오프)·메시지 → 스토어 디스패치
├── ParticipantsBar       # 아바타 스택 (색상 = 유저 색)
├── SearchPanel           # 검색 입력 + 결과 리스트 + 최근 검색 활동 피드
├── NaverMap
│   ├── PresenceLayer     # 타인 뷰포트 사각형 + 커서 (유저 색)
│   ├── PinLayer          # 흔적·핀·즐겨찾기 마커 + 필터
│   └── PinDetailSheet    # 장소 상세 + [핀 꽂기] [⭐] 버튼
└── ConnectionBadge       # 연결 상태 표시
```

### 에러 처리

- WS 끊김: ConnectionBadge에 "재연결 중" 표시, presence 레이어 흐리게. 재연결 성공 시
  `welcome` 스냅샷으로 presence 복원 + 핀 쿼리 재검증.
- REST 실패: TanStack Query retry 1회 + 사용자 토스트.
- 서버: panic recover 미들웨어, 요청 로깅, 네이버 API 실패는 사용자 메시지로 변환.

## 테스트 전략

- **Go 허브 유닛 테스트가 핵심**: 입장/브로드캐스트/퇴장, 느린 클라이언트 강퇴,
  유령 세션 정리, 멀티 탭 퇴장 판정. 항상 `go test -race`.
- API 핸들러: `httptest` + 로컬 Postgres(docker-compose) 통합 테스트.
- 프로토콜 드리프트 방지: CI에서 tygo 재생성 후 `git diff --exit-code`.
- 프론트: presence 스토어·스로틀 유닛 테스트 위주.
- **Playwright 스모크 1개**: 브라우저 컨텍스트 2개로 같은 보드 접속, 한쪽의 커서·핀이
  다른 쪽에 보이는지 검증. 서비스의 핵심 가치를 통째로 커버하는 테스트.
- CI(GitHub Actions): web lint+typecheck+test / server `go vet` + `go test -race` /
  tygo 드리프트 체크.

## 향후 확장 경로 (v1에서 구현하지 않음)

- **계정 연결**: `auth_identities` 테이블 추가 + 소셜 로그인. 기존 데이터 자동 귀속.
- **일정·AI 추천**: 쌓인 핀 위에 `itineraries` 테이블을 얹는다. 국내 경로 계산은
  구글이 불가하므로 네이버/카카오/TMAP 경로 API 추가 검토.
- **해외 확장**: 장소 검색·지도 레이어가 프로바이더 주입식이므로 필요 시 해외용
  프로바이더(구글 등)를 병행하는 옵션. v1은 국내 전용.
- **다중 서버 노드**: 허브 상태를 Redis pub/sub으로 공유. v1은 단일 노드 전제.
