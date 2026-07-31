# 핀투게더 (Pin-to-Gather)

핀투게더는 가입 없이 지도 링크를 공유하고, 여러 사람이 장소를 모아 평가한 뒤 이번에 갈 곳과
후보군을 함께 만드는 서비스입니다. 한 장소만 뽑는 투표가 아니라 식사·카페·놀거리처럼 여러
장소를 동시에 결정할 수 있습니다.

## 기술 스택

Next.js, React, TypeScript, NaverMaps, WebSocket, Emotion, Turborepo, pnpm

## 배포

- 웹: [https://pintogather.todari.dev](https://pintogather.todari.dev) (Vercel)
- API·WebSocket: [https://api.pintogather.todari.dev](https://api.pintogather.todari.dev) (EC2, Nginx, Docker)
- 데이터베이스: EC2 내부 전용 PostgreSQL 16

EC2 배포용 이미지·Compose·Nginx 설정은 `deploy/ec2`에 있습니다. 서버는 로컬 호스트 포트에만
바인딩하고 외부 요청은 TLS가 적용된 Nginx를 통해 전달합니다.

## 주요 기능

- **익명 공유 보드**: 가입 없이 보드를 만들고 UUID 링크로 바로 참여합니다.
- **장소 검색**: 네이버 지역검색 결과를 최대 5개까지 확인합니다.
- **실시간 presence**: 참여자, 지도 뷰포트, 커서, 검색 활동을 공유합니다.
- **장소 수집**: 상세를 확인한 장소는 흔적으로 남고, 함께 평가할 장소는 보드에 담습니다.
- **후보 그룹**: 장소를 수집함·유력 후보·갈 곳·다음 기회·제외로 분류합니다.
- **방문 카테고리**: 식사·카페·술·놀거리·숙소·기타로 여러 방문 목적을 구성합니다.
- **공동 평가**: 참여자마다 가고 싶어요·괜찮아요·이번엔 어려워요와 한 줄 메모를 남깁니다.
- **공동 즐겨찾기**: 참여자별 즐겨찾기와 전체 카운트를 실시간으로 동기화합니다.
- **날짜별 일정**: 여행 기간을 정하고 갈 곳을 날짜별로 배치해 방문 순서를 함께 조정합니다.
- **여행 중 모드**: 오늘 진행률·다음 장소·네이버 길찾기·방문 완료를 실시간으로 공유합니다.

AI 추천은 현재 V1 범위에 포함되지 않으며, 공유 핀과 일정 데이터를 기반으로 확장할 예정입니다.

## 설치 및 실행

### 요구 사항

- Node.js 20.15.1 이상
- pnpm 9
- Go 1.25.7 이상
- Docker

### 설치

```sh
git clone https://github.com/Todari/pin-to-gather.git
cd pin-to-gather
pnpm install
```

### 개발 서버 실행

```sh
docker compose up -d
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env.local
pnpm dev
```

실제 장소 검색은 `apps/server/.env`의 `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`, 지도 렌더링은
`apps/web/.env.local`의 `NEXT_PUBLIC_NCP_CLIENT_ID`가 필요합니다.

### 빌드

```sh
pnpm build
```

### E2E 테스트

기본 Playwright E2E는 전용 포트에서 웹·API·네이버 지역검색 페이크 서버를 자동으로 실행하고,
네이버 지도 SDK를 브라우저 스텁으로 대체합니다. 실서비스 키 없이도 보드 생성부터 두 사용자
presence, 검색, 두 장소의 후보 그룹화, 평가·메모·날짜별 일정·방문 완료 동기화, 재연결 정합성,
모바일 조작부와 오류 토스트까지 검증하며 CI에서도 같은 테스트를 실행합니다.

1. `docker compose up -d`로 Postgres를 실행합니다.
2. 최초 1회 `pnpm --filter web exec playwright install chromium`을 실행합니다.
3. `pnpm --filter web e2e`를 실행합니다.

실제 NCP 지도 SDK까지 확인하려면 키를 전달해 아래 명령을 실행합니다. 장소 검색은 이 경우에도
결정적인 테스트 결과를 위해 페이크 서버를 사용합니다.

```sh
NEXT_PUBLIC_NCP_CLIENT_ID=발급받은키 pnpm --filter web e2e:real-map
```

배포된 환경의 API·WebSocket·두 사용자 동기화를 직접 확인하려면 로컬 서버 대신 원격 URL을
지정합니다. 실제 지도까지 검증할 때는 `E2E_REAL_NCP_MAP=1`을 함께 전달합니다.

```sh
E2E_REMOTE=1 \
PLAYWRIGHT_BASE_URL=https://pintogather.todari.dev \
pnpm --filter web e2e
```

NCP Maps 애플리케이션의 Web Service URL에는 프로덕션 웹 도메인을 별도로 허용해야 합니다.

## 디렉토리 구조

- `apps/server`: Go API·WebSocket 서버
- `apps/web`: 메인 웹 애플리케이션
- `packages/protocol`: Go에서 생성되는 공유 TypeScript 프로토콜
- `packages/ui`: 공통 UI 컴포넌트 라이브러리
- `packages/eslint-config`: ESLint 설정
- `packages/typescript-config`: TypeScript 설정

## 기여 방법

1. 이슈를 생성합니다.
2. 이 저장소를 포크합니다.
3. 새로운 브랜치를 생성합니다. (`git checkout -b feature/#{이슈번호}`)
4. 변경 사항을 커밋합니다. (`git commit -am 'Add new feature'`)
5. 브랜치에 푸시합니다. (`git push origin feature/#{이슈번호}`)
6. dev 브랜치로 Pull Request를 생성합니다.

## 문의

질문이나 제안 사항이 있으시면 [이슈](https://github.com/Todari/pin-to-gather/issues) 페이지를 통해 문의해 주세요.
