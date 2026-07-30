# 리빌드 Plan 3/3: 프론트엔드 + E2E·CI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) 구문.

**Goal:** apps/web을 새로 작성해 "지도 위의 피그마" v1을 완성한다 — 네이버 지도 위 실시간 presence(뷰포트·커서·검색), 핀 3단계·즐겨찾기, 멀티컨텍스트 E2E와 CI까지.

**Architecture:** Next.js 15 App Router 유지, 구 소스 전면 삭제 후 재작성. 지도는 NCP Web Dynamic Map(네이버 JS v3)을 얇은 로더 훅으로 직접 통합(외부 React 래퍼 미사용 — 의존 최소·학습 취지). 상태는 TanStack Query(영속: 보드·핀) + zustand(presence 고빈도). WS는 서브프로토콜 인증(`pintogather.v1` + `pintogather-token.<token>`), welcome은 리셋 스냅샷. 타입은 전부 `@pin-to-gather/protocol` 소비(수동 타입 정의 금지). 스펙: `docs/superpowers/specs/2026-07-28-rebuild-design.md` 프론트엔드 절.

**Tech Stack:** Next.js 15, React 18, @pin-to-gather/ui·protocol, TanStack Query v5, zustand, vitest(+@testing-library 불요, 로직 유닛만), Playwright, 네이버 지도 JS v3.

## Global Constraints (클라이언트 가이드 — 2a·2b·2c 인계 통합)

- WS 접속: 서브프로토콜 2종 제시 필수. welcome은 presence 전체 리셋. 미지 userId의 viewport/cursor/user_left는 무시
- `pin_upserted`는 본인에게도 온다 — 브로드캐스트엔 `favoritedByMe`가 없으므로 **기존 로컬 값 보존 병합**(통째 치환 금지). `favorite_changed`는 델타 아닌 스냅샷(favoriteCount 절대값) — 멱등 반영
- 핀 조작 UI는 WS 연결 성공(=board_members 등록) 후 활성화 — 뮤테이션은 멤버 한정
- 스로틀: viewport 250ms, cursor 50ms (클라이언트 측)
- 좌표는 항상 `{lat,lng}` 명명 필드. 프로토콜 타입은 `@pin-to-gather/protocol`에서만 import — 앱 안에서 와이어 타입 재정의 금지
- 검색 결과로 핀 POST 시 `placeId`만 전송(서버 캐시가 이미 채워져 있음)
- env: `NEXT_PUBLIC_API_BASE_URL`(기본 http://localhost:8080), `NEXT_PUBLIC_WS_BASE_URL`(ws://localhost:8080), `NEXT_PUBLIC_NCP_KEY_ID`
- lint `--max-warnings 0`·check-types 그린 유지, 커밋 컨벤션 + 한국어, 브랜치 `feature/rebuild-3`(dev에서 분기)
- 네이버 지도 스크립트: `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=<KEY>` 1회 주입

## File Structure (apps/web 재작성 목표)

```
apps/web/
├── app/layout.tsx, page.tsx(보드 생성+최근 보드), [boardUuid]/page.tsx(보드 화면)
├── lib/config.ts(env), api.ts(fetch 래퍼: Bearer·에러 봉투), identity.ts(토큰 부트스트랩),
│   throttle.ts, recentBoards.ts(localStorage)
├── hooks/useNaverMaps.ts(스크립트 로더), useBoardSocket.ts(연결·재연결·디스패치),
│   useBoard.ts/usePins.ts(TanStack Query + WS 캐시 갱신)
├── stores/presence.ts (zustand: 참여자·뷰포트·커서·검색 피드)
├── components/NaverMap/, PresenceLayer/, PinLayer/, SearchPanel/, ParticipantsBar/,
│   PinDetailSheet/, ConnectionBadge/
├── e2e/board-sync.spec.ts (Playwright)
└── __tests__/ (vitest: presence 스토어·스로틀·병합 규칙)
.github/workflows/ci.yml
```

---

### Task 1: 기반 재작성 — 구 소스 제거, API·identity·보드 생성

**Files:** 구 apps/web 소스 전면 삭제(app/, components/, hooks/, api/, utils/, type/, constants/ — fonts 등 자산은 필요 시 유지), package.json 의존 정리(`socket.io` 제거, `@pin-to-gather/protocol`·`zustand`·`vitest` 추가), lib/{config,api,identity,recentBoards}.ts + 유닛 테스트, app/layout.tsx(ClientProvider 재작성, lang="ko"), app/page.tsx(보드 생성 + 최근 보드 목록), app/[boardUuid]/page.tsx(보드 로드 + 404 화면 — 지도는 Task 2)

**Binding:**
- `api.ts`: `apiFetch<T>(path, init?)` — Bearer 자동 첨부, 비2xx면 에러 봉투 `{error}` 파싱해 한국어 메시지로 throw. protocol 타입으로 제네릭 소비
- `identity.ts`: `ensureIdentity(): Promise<{user: User; token: string}>` — localStorage `ptg.identity`에 저장, 없거나 401이면 POST /api/users로 재발급
- 보드 생성 성공 시 `/{uuid}` 라우팅 + recentBoards 기록(최근 5개, 제목·uuid·방문시각). 404 보드는 "보드를 찾을 수 없어요" 화면(기존 버그의 프론트 측 방지)
- vitest 셋업: `pnpm --filter web test`가 lib·stores 유닛을 실행 (jsdom 불요, node 환경)
- 검증: `pnpm build && pnpm lint`, `pnpm --filter web check-types`, `pnpm --filter web test`
- Commit: `feat: 웹 기반 재작성 (identity 부트스트랩·API 클라이언트·보드 생성)`

### Task 2: 네이버 지도 통합

**Files:** hooks/useNaverMaps.ts, components/NaverMap/NaverMap.tsx, [boardUuid]/page.tsx에 전면 지도, .env.example(웹)

**Binding:**
- `useNaverMaps()`: ncpKeyId로 스크립트 1회 주입(중복 방지), 로드 상태 반환. 키 미설정 시 명시적 안내 화면
- `NaverMap`: 지도 인스턴스 생성(기본 중심 서울, zoom 12), `onReady(map)` 콜백으로 상위에 인스턴스 전달, 언마운트 시 destroy. bounds_changed·mousemove 이벤트를 props 콜백으로 노출(스로틀은 호출부)
- 검증: build/lint/check-types + `pnpm dev`로 지도 렌더 수동 확인(controller가 실키로 스모크)
- Commit: `feat: 네이버 지도 통합 (로더 훅·지도 컴포넌트)`

### Task 3: 실시간 presence — 소켓·스토어·레이어

**Files:** hooks/useBoardSocket.ts, stores/presence.ts(+유닛 테스트), lib/throttle.ts(+테스트), components/{PresenceLayer,ParticipantsBar,ConnectionBadge}/

**Binding:**
- `useBoardSocket(boardUuid)`: 서브프로토콜 인증, 지수 백오프 재연결(1s→2s→…max 30s), 연결 상태 노출. 메시지 디스패치: welcome→스토어 리셋, user_joined/left, viewport/cursor→갱신(미지 userId 무시), search_activity→피드(최근 10건), pin_upserted/favorite_changed→usePins 캐시 갱신 콜백
- presence 스토어 유닛 테스트: 리셋 스냅샷, 미지 userId 무시, 멀티탭 시나리오(동일 userId 이벤트), 피드 상한
- `PresenceLayer`: 타 유저 뷰포트 사각형(naver.maps.Rectangle, 유저 색) + 커서(CustomOverlay, 색 점+닉네임). 자기 자신은 그리지 않음
- 지도 이벤트→소켓 송신: viewport 250ms·cursor 50ms 스로틀(유닛 테스트)
- 검증: 유닛 테스트 + 브라우저 2탭 수동 확인(controller 스모크)
- Commit: `feat: 실시간 presence (소켓 훅·스토어·뷰포트/커서 레이어)`

### Task 4: 검색·핀 UI

**Files:** components/{SearchPanel,PinLayer,PinDetailSheet}/, hooks/usePins.ts·useSearch.ts

**Binding:**
- SearchPanel: 검색 입력(제출 시 GET search), 결과 리스트(최대 5), 결과 클릭→지도 이동+상세 시트, 검색 활동 피드 표시. 결과 마커는 임시 표시(핀과 구분)
- PinDetailSheet: 장소 정보 + [핀 꽂기](결과에서 열면 POST pins→trace 후 PATCH pinned? — 아니, 스펙: 상세 열람=trace 자동, "핀 꽂기"=pinned 전환. 시트 열림 시 POST pins(trace), 버튼으로 PATCH pinned, ⭐로 favorite 토글). WS 미연결 시 버튼 비활성
- PinLayer: usePins(TanStack Query) + WS 갱신 — pin_upserted는 favoritedByMe 보존 병합, favorite_changed는 스냅샷 반영(유닛 테스트로 병합 규칙 고정). 마커: trace 반투명/pinned 실선/⭐ 배지, "핀만 보기" 필터 토글
- 검증: 병합 규칙 유닛 테스트 + build/lint + 수동 스모크
- Commit: `feat: 검색 패널과 핀 생명주기 UI`

### Task 5: Playwright E2E + CI

**Files:** apps/web/e2e/board-sync.spec.ts, playwright.config.ts, .github/workflows/ci.yml, turbo.json(build outputs `apps/server/bin/**` 정리), packages/protocol package.json(lint 스크립트 편입)

**Binding:**
- E2E(로컬 실행 기준, 실키·실서버 필요): 컨텍스트 2개 — A가 보드 생성, B가 같은 URL 접속 → A 화면에 B 참여 표시, B 마우스 이동→A에 커서 표시, A 검색→핀 꽂기→B 지도에 핀 등장. `pnpm --filter web e2e` (사전조건: 서버+DB 기동, NCP 키 — README에 명시)
- CI(GitHub Actions, push/PR to dev·main): server 잡(postgres 서비스 컨테이너, `go vet`+`go test -race -p 1`, sqlc·tygo 드리프트 체크 — Linux라 CGO 플래그 불요), web 잡(pnpm install, turbo lint·check-types·build, vitest). E2E는 CI 제외(실키 필요 — 로컬 전용, 주석으로 명시)
- 검증: 로컬 E2E 통과 영상 대신 컨트롤러 실행 확인, CI는 파일 lint 수준(실행은 push 후)
- Commit: `feat: 멀티컨텍스트 E2E와 CI 워크플로 추가`

## 완료 기준 (Plan 3 = v1 완성)

- `pnpm build && pnpm lint && pnpm --filter web check-types && pnpm --filter web test` 그린
- 로컬 E2E(board-sync) 통과
- 브라우저 2개로 실시간 동기화 육안 데모 가능 (커서·뷰포트·검색·핀·즐겨찾기)

## 백로그 (v1 이후)

2b·2c 인계 잔여: q 상한+rate limit, 502/500 통일, ORDER BY 타이브레이커, malformed-coordinate
테스트, CONCURRENTLY 인덱스 문서화, placeId 해시 안정화 검토, 배포(Vercel+Fly/Railway).
