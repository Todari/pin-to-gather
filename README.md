<div align="center">
  <img src="apps/web/app/icon.svg" width="96" alt="핀투게더 로고" />

# 핀투게더

**친구들과 장소를 모으고 함께 결정하는 실시간 여행 계획 지도**

가입 없이 지도 링크를 공유하고 맛집·카페·관광지를 모아 이번에 갈 곳, 유력 후보와 날짜별 일정을
함께 정할 수 있습니다.

[서비스 이용하기](https://pintogather.todari.dev) ·
[문제 제보](https://github.com/Todari/pin-to-gather/issues)

</div>

![핀투게더 미리보기](https://pintogather.todari.dev/opengraph-image)

## 왜 핀투게더인가요?

여러 명이 여행 장소를 정할 때는 메신저에 지도 링크가 흩어지고, 한 번의 투표로는 식사·카페·놀거리처럼
여러 목적의 장소를 동시에 결정하기 어렵습니다. 핀투게더는 검색부터 후보 정리, 의견 공유와 일정 배치까지
하나의 실시간 지도에서 이어줍니다.

## 핵심 기능

| 기능           | 설명                                                               |
| -------------- | ------------------------------------------------------------------ |
| 익명 공유 보드 | 가입 없이 보드를 만들고 UUID 링크로 바로 참여합니다.               |
| 실시간 지도    | 참여자, 지도 뷰포트, 커서와 검색 활동을 WebSocket으로 공유합니다.  |
| 장소 검색·수집 | 네이버 지역검색 결과를 확인하고 함께 볼 장소를 지도에 담습니다.    |
| 후보 그룹      | 수집함·유력 후보·갈 곳·다음 기회·제외로 장소를 분류합니다.         |
| 공동 평가      | 참여자별 의견, 한 줄 메모와 즐겨찾기 수를 실시간으로 동기화합니다. |
| 날짜별 일정    | 여행 기간을 정하고 장소를 날짜별 방문 순서에 맞게 배치합니다.      |
| 여행 중 모드   | 오늘 진행률, 다음 장소, 길찾기와 방문 완료 상태를 함께 봅니다.     |

## 사용 흐름

1. 보드를 만들고 발급된 링크를 친구들에게 공유합니다.
2. 네이버 지도에서 장소를 검색하거나 지도 위 장소를 살펴봅니다.
3. 마음에 드는 장소를 보드에 담고 후보 그룹과 방문 카테고리를 정합니다.
4. 각자 의견·메모·즐겨찾기를 남기며 갈 곳을 좁힙니다.
5. 여행 날짜별로 장소와 방문 순서를 배치합니다.
6. 여행 중에는 오늘 모드에서 다음 장소와 방문 완료 상태를 공유합니다.

## 기술 구성

| 영역           | 기술                                                      |
| -------------- | --------------------------------------------------------- |
| Web            | Next.js 15, React 18, TypeScript, TanStack Query, Zustand |
| Map            | Naver Maps JavaScript API, Naver Local Search API         |
| Server         | Go, WebSocket, sqlc                                       |
| Database       | PostgreSQL 16                                             |
| Contract       | Go DTO에서 생성하는 공유 TypeScript 프로토콜              |
| Test           | Go test, Vitest, Playwright                               |
| Infrastructure | Vercel, AWS EC2, Docker Compose, Nginx                    |

```text
브라우저 ── HTTPS ── Next.js Web (Vercel)
   │
   ├─ REST ─────┐
   └─ WebSocket ┤
                ▼
        Go API (EC2, Nginx)
                │
                ├─ PostgreSQL
                └─ Naver Local Search API
```

## 저장소 구조

```text
.
├── apps
│   ├── web                 # Next.js 웹 애플리케이션과 E2E
│   └── server              # Go REST·WebSocket 서버와 DB 마이그레이션
├── packages
│   ├── protocol            # Go에서 생성하는 공유 TypeScript 프로토콜
│   ├── ui                  # 공용 UI 컴포넌트
│   ├── eslint-config       # 공용 ESLint 설정
│   └── typescript-config   # 공용 TypeScript 설정
├── deploy
│   └── ec2                 # 프로덕션 Docker Compose·Nginx 설정
└── docs                    # 리빌드 설계와 구현 기록
```

> 현재 운영 서비스와 이 문서는 `feature/rebuild-3` 계열의 리빌드 코드를 기준으로 합니다.

## 로컬 개발

### 요구 사항

- Node.js 20.15.1 이상
- pnpm 9
- Go 1.25.7 이상
- Docker와 Docker Compose

### 설치와 실행

```bash
corepack enable
corepack prepare pnpm@9.0.0 --activate
pnpm install

docker compose up -d
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env.local
pnpm dev
```

실제 장소 검색에는 서버의 `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`, 지도 렌더링에는 웹의
`NEXT_PUBLIC_NCP_CLIENT_ID`가 필요합니다. 실제 값은 저장소에 커밋하지 마세요.

## 검증

```bash
pnpm build
pnpm --filter web check-types
pnpm --filter web test
```

### E2E

기본 Playwright E2E는 웹·API·네이버 지역검색 페이크 서버를 전용 포트에서 실행하고 지도 SDK를
브라우저 스텁으로 대체합니다. 실서비스 키 없이도 보드 생성, 두 사용자 presence, 장소 검색과 후보
그룹화, 평가·메모·일정·방문 완료 동기화, 재연결 정합성과 SEO 메타데이터를 검증합니다.

```bash
docker compose up -d
pnpm --filter web exec playwright install chromium # 최초 1회
pnpm --filter web e2e
```

실제 NCP 지도 SDK 또는 배포 환경을 확인할 때는 다음 옵션을 사용합니다.

```bash
NEXT_PUBLIC_NCP_CLIENT_ID=발급받은키 pnpm --filter web e2e:real-map

E2E_REMOTE=1 \
PLAYWRIGHT_BASE_URL=https://pintogather.todari.dev \
pnpm --filter web e2e
```

## 배포

- Web: [pintogather.todari.dev](https://pintogather.todari.dev) — Vercel
- API·WebSocket: [api.pintogather.todari.dev](https://api.pintogather.todari.dev) — EC2, Nginx, Docker
- Database: EC2 내부 전용 PostgreSQL 16

서버는 로컬 호스트 포트에만 바인딩하고, 외부 API·WebSocket 요청은 TLS가 적용된 Nginx를 통해
전달합니다. API 배포는 `deploy/ec2`의 Dockerfile과 Compose 설정을 사용해 수동으로 진행합니다.

## 검색 노출 정책

- 검색 대상은 공개 랜딩 한 페이지이며 공유 보드 UUID는 sitemap에 넣지 않습니다.
- 공유 보드에는 `noindex`, `nofollow`, `noarchive`, `nosnippet`을 적용합니다.
- 대표 주소는 `https://pintogather.todari.dev`이며 홈은 이 주소를 canonical로 사용합니다.
- `robots.txt`, `sitemap.xml`, Open Graph 이미지, WebSite·WebApplication JSON-LD, PWA manifest와
  `llms.txt`를 제공합니다.
