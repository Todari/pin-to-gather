import {fileURLToPath} from 'node:url';
import {expect, test, type BrowserContext} from '@playwright/test';

declare global {
  interface Window {
    __ptgSocketControl?: {
      block: () => void;
      unblock: () => void;
    };
    __ptgSharedURL?: string;
  }
}

const naverMapsStubPath = fileURLToPath(new URL('./support/naver-maps-stub.js', import.meta.url));
const useMapStub = process.env.E2E_REAL_NCP_MAP !== '1';
const isNaverMapAuthResponse = (url: string) => {
  const parsed = new URL(url);
  return (
    parsed.hostname === 'oapi.map.naver.com' && (parsed.pathname === '/v1/validatev3' || parsed.pathname === '/v3/auth')
  );
};

async function prepareContext(context: BrowserContext, controlSocket = false) {
  if (useMapStub) await context.addInitScript({path: naverMapsStubPath});
  if (!controlSocket) return;

  await context.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    let blocked = false;
    let latestSocket: WebSocket | null = null;
    const ControlledWebSocket = new Proxy(NativeWebSocket, {
      construct(target, args) {
        if (blocked) throw new Error('e2e-blocked-websocket');
        const socket = Reflect.construct(target, args) as WebSocket;
        latestSocket = socket;
        return socket;
      },
    });

    Object.defineProperty(window, 'WebSocket', {value: ControlledWebSocket, configurable: true});
    window.__ptgSocketControl = {
      block: () => {
        blocked = true;
        latestSocket?.close();
      },
      unblock: () => {
        blocked = false;
      },
    };
  });
}

function localISODate(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

test('두 참여자의 presence·핀·재연결 정합성과 오류 토스트가 동작한다', async ({browser}) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  await Promise.all([prepareContext(contextA, true), prepareContext(contextB)]);
  await contextA.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        window.__ptgSharedURL = data.url;
      },
    });
  });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    await pageA.goto('/');
    await pageA.getByRole('textbox', {name: '지도 이름'}).fill(`E2E 공유 지도 ${Date.now()}`);
    const firstMapAuthResponse = useMapStub
      ? null
      : pageA.waitForResponse(response => isNaverMapAuthResponse(response.url()));
    await pageA.getByRole('button', {name: '지도 생성하기'}).click();
    await expect(pageA).toHaveURL(/\/[0-9a-f-]{36}$/);
    if (firstMapAuthResponse) expect((await firstMapAuthResponse).ok()).toBe(true);
    await expect(pageA.getByText('연결됨', {exact: true})).toBeVisible();
    await expect(pageA.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await pageA.getByRole('button', {name: '사용법 닫기'}).last().click();
    await pageA.getByTestId('board-share').click();
    await expect(pageA.getByTestId('board-share')).toHaveAttribute('aria-label', '친구 초대 링크 공유됨');
    expect(await pageA.evaluate(() => window.__ptgSharedURL)).toBe(pageA.url());
    const selfTitleA = await pageA.locator('[title$=" (나)"]').getAttribute('title');
    expect(selfTitleA).not.toBeNull();
    const nicknameA = selfTitleA!.replace(/ \(나\)$/, '');

    const boardURL = pageA.url();
    const secondMapAuthResponse = useMapStub
      ? null
      : pageB.waitForResponse(response => isNaverMapAuthResponse(response.url()));
    await pageB.goto(boardURL);
    if (secondMapAuthResponse) expect((await secondMapAuthResponse).ok()).toBe(true);
    await expect(pageB.getByText('연결됨', {exact: true})).toBeVisible();
    await pageB.getByRole('button', {name: '사용법 닫기'}).last().click();
    await expect(pageA.getByText('2명 참여 중', {exact: true})).toBeVisible();

    const selfTitle = await pageB.locator('[title$=" (나)"]').getAttribute('title');
    expect(selfTitle).not.toBeNull();
    const nicknameB = selfTitle!.replace(/ \(나\)$/, '');

    await pageB.getByTestId('naver-map').hover({position: {x: 500, y: 350}});
    const remoteCursor = pageA.getByTestId('remote-cursor').filter({hasText: nicknameB});
    await expect(remoteCursor).toBeVisible();

    await pageA.getByRole('textbox', {name: '장소를 검색해보세요'}).fill('서울역 카페');
    const searchResponse = pageA.waitForResponse(
      response => response.url().includes('/search?q=') && response.request().method() === 'GET',
    );
    await pageA.getByRole('button', {name: '검색'}).click();
    expect((await searchResponse).ok()).toBe(true);
    await expect(pageA.getByTestId('search-result')).toHaveCount(5);

    const searchResults = pageA.getByTestId('search-result');
    const firstResult = searchResults.first();
    const traceResponse = pageA.waitForResponse(
      response => response.url().endsWith('/pins') && response.request().method() === 'POST',
    );
    await firstResult.click();
    expect((await traceResponse).status()).toBe(201);

    const pinButton = pageA.getByRole('button', {name: '여행 후보에 추가'});
    await expect(pinButton).toBeEnabled();
    const naverMapLink = pageA.getByRole('link', {name: /네이버 지도에서 사진·리뷰 보기/});
    await expect(naverMapLink).toBeVisible();
    const naverHref = await naverMapLink.getAttribute('href');
    expect(naverHref).not.toBeNull();
    const naverURL = new URL(naverHref!);
    expect(naverURL.hostname).toBe('map.naver.com');
    if (naverURL.pathname.includes('/p/search/')) {
      const placeName = await pageA.locator('.pin-detail-sheet h2').innerText();
      expect(decodeURIComponent(naverURL.pathname.split('/').at(-1) ?? '')).toBe(placeName);
    }
    const routeLinks = pageA.getByTestId('naver-route-link');
    await expect(routeLinks).toHaveCount(2);
    const routeHrefs = await routeLinks.evaluateAll(links => links.map(link => (link as HTMLAnchorElement).href));
    expect(routeHrefs.some(href => href.startsWith('nmap://route/public?'))).toBe(true);
    expect(routeHrefs.some(href => href.startsWith('nmap://route/walk?'))).toBe(true);
    await expect(pageA.getByText('LATITUDE', {exact: true})).toHaveCount(0);
    await expect(pageA.getByText('BOARD STATE', {exact: true})).toHaveCount(0);
    if (useMapStub) {
      await expect(
        pageA.locator('.pin-detail-sheet').getByText('서울역 카페 여행 중 쉬어가기 좋은 장소', {exact: true}),
      ).toBeVisible();
    }
    const pinResponse = pageA.waitForResponse(
      response => /\/api\/pins\/\d+$/.test(response.url()) && response.request().method() === 'PATCH',
    );
    await pinButton.click();
    expect((await pinResponse).ok()).toBe(true);
    const pinnedMarker = pageB.locator('[data-testid="pin-marker"][data-pin-state="pinned"]');
    await expect(pinnedMarker).toBeVisible();
    await expect(pinnedMarker).toHaveAttribute('title', new RegExp(`${nicknameA} 저장$`));
    await expect(pageA.getByTestId('pin-saved-by')).toContainText(`저장한 사람 · ${nicknameA} (나)`);

    const candidateResponse = pageA.waitForResponse(
      response => /\/api\/pins\/\d+\/planning$/.test(response.url()) && response.request().method() === 'PATCH',
    );
    await pageA.getByRole('button', {name: '유력 후보', exact: true}).click();
    expect((await candidateResponse).ok()).toBe(true);
    const candidateMarker = pageB.locator(
      '[data-testid="pin-marker"][data-pin-state="pinned"][data-pin-bucket="candidate"]',
    );
    await expect(candidateMarker).toBeVisible();
    await expect(candidateMarker.locator(':scope > div')).toHaveCSS('background-color', 'rgb(255, 227, 110)');
    await expect(candidateMarker).not.toContainText('후');
    const categoryResponse = pageA.waitForResponse(
      response => /\/api\/pins\/\d+\/planning$/.test(response.url()) && response.request().method() === 'PATCH',
    );
    await pageA.getByRole('button', {name: '카페', exact: true}).click();
    expect((await categoryResponse).ok()).toBe(true);

    const reactionResponse = pageA.waitForResponse(
      response => /\/api\/pins\/\d+\/evaluation$/.test(response.url()) && response.request().method() === 'PUT',
    );
    await pageA
      .locator('.pin-detail-sheet')
      .getByRole('button', {name: /^가고 싶어요/})
      .click();
    expect((await reactionResponse).ok()).toBe(true);
    await pageA.getByRole('textbox', {name: '평가 메모'}).fill('첫 코스로 꼭 가고 싶어요');
    const noteResponse = pageA.waitForResponse(
      response => /\/api\/pins\/\d+\/evaluation$/.test(response.url()) && response.request().method() === 'PUT',
    );
    await pageA.getByRole('button', {name: '평가 메모 저장'}).click();
    expect((await noteResponse).ok()).toBe(true);

    await expect(pageB.getByTestId('place-group-candidate').getByTestId('place-board-card')).toHaveCount(1);
    await expect(pageB.getByTestId('place-group-candidate')).toContainText('♥1');
    await expect(pageB.getByTestId('place-card-saved-by')).toContainText(`${nicknameA} 저장`);
    await pageB.getByTestId('place-group-candidate').getByTestId('place-board-card').click();
    await expect(pageB.getByText('첫 코스로 꼭 가고 싶어요', {exact: true})).toBeVisible();
    await expect(pageB.getByTestId('pin-saved-by')).toContainText(`저장한 사람 · ${nicknameA}`);

    await pageB.getByTestId('board-guide-toggle').click();
    await expect(pageB.getByTestId('board-guide')).toBeVisible();
    const layerOrder = await pageB.evaluate(() => {
      const z = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`${selector} 레이어를 찾지 못했습니다.`);
        return Number.parseInt(getComputedStyle(element).zIndex, 10);
      };
      return {
        search: z('.search-panel'),
        board: z('.place-board'),
        detail: z('.pin-detail-sheet'),
        backdrop: z('.board-guide-backdrop'),
        guide: z('.board-guide'),
      };
    });
    expect(layerOrder.guide).toBeGreaterThan(layerOrder.backdrop);
    expect(layerOrder.backdrop).toBeGreaterThan(layerOrder.detail);
    expect(layerOrder.detail).toBeGreaterThan(layerOrder.board);
    expect(layerOrder.board).toBeGreaterThan(layerOrder.search);
    await pageB.getByRole('button', {name: '사용법 닫기'}).last().click();

    await pageA.locator('.pin-detail-sheet').getByRole('button', {name: '닫기', exact: true}).click();
    const secondTraceResponse = pageA.waitForResponse(
      response => response.url().endsWith('/pins') && response.request().method() === 'POST',
    );
    await searchResults.nth(1).click();
    expect((await secondTraceResponse).status()).toBe(201);
    await pageA.getByRole('button', {name: '여행 후보에 추가'}).click();
    await pageA.getByRole('button', {name: '갈 곳', exact: true}).click();
    await pageA.getByRole('button', {name: '식사', exact: true}).click();

    await expect(pageB.getByTestId('place-group-selected').getByTestId('place-board-card')).toHaveCount(1);
    await expect(pageB.getByTestId('place-group-candidate').getByTestId('place-board-card')).toHaveCount(1);
    const selectedMarker = pageB.locator(
      '[data-testid="pin-marker"][data-pin-state="pinned"][data-pin-bucket="selected"]',
    );
    await expect(selectedMarker).toBeVisible();
    await expect(selectedMarker.locator(':scope > div')).toHaveCSS('background-color', 'rgb(255, 112, 67)');
    await expect(selectedMarker).not.toContainText('갈');

    const firstSelectedResponse = pageB.waitForResponse(
      response => /\/api\/pins\/\d+\/planning$/.test(response.url()) && response.request().method() === 'PATCH',
    );
    await pageB.getByRole('button', {name: '갈 곳', exact: true}).click();
    expect((await firstSelectedResponse).ok()).toBe(true);
    const selectedCards = pageB.getByTestId('place-group-selected').getByTestId('place-board-card');
    await expect(selectedCards).toHaveCount(2);
    await pageB.locator('.pin-detail-sheet').getByRole('button', {name: '닫기', exact: true}).click();
    const selectedIdsBefore = await selectedCards.evaluateAll(cards =>
      cards.map(card => card.getAttribute('data-pin-id')),
    );
    expect(selectedIdsBefore.every(Boolean)).toBe(true);
    await selectedCards
      .first()
      .getByRole('button', {name: /뒤 순서로$/})
      .click();
    await expect(selectedCards.first()).toHaveAttribute('data-pin-id', selectedIdsBefore[1]!);
    await expect(selectedCards.getByTestId('visit-order')).toHaveText(['1', '2']);
    await selectedCards.first().getByRole('button').first().click();

    await pageA.evaluate(() => window.__ptgSocketControl?.block());
    await expect(pageA.getByText('재연결 중', {exact: true})).toBeVisible();
    await expect(pageA.getByRole('button', {name: '여행 후보에서 빼기'})).toBeDisabled();
    if (useMapStub) {
      await expect.poll(() => remoteCursor.evaluate(element => element.style.opacity)).toBe('0.28');
    }

    await pageB.getByRole('button', {name: '여행 후보에서 빼기'}).click();
    await expect(pageB.locator('[data-testid="pin-marker"][data-pin-state="trace"]')).toHaveCount(1);
    await expect(pageA.locator('[data-testid="pin-marker"][data-pin-state="pinned"]')).toHaveCount(2);

    await pageA.evaluate(() => window.__ptgSocketControl?.unblock());
    await expect(pageA.getByText('연결됨', {exact: true})).toBeVisible();
    await expect(pageA.locator('[data-testid="pin-marker"][data-pin-state="trace"]')).toHaveCount(1);
    if (useMapStub) {
      await expect.poll(() => remoteCursor.evaluate(element => element.style.opacity)).toBe('1');
    }

    await pageA.route(/\/api\/boards\/[^/]+\/search\?/, async route => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        headers: {'access-control-allow-origin': '*'},
        body: JSON.stringify({error: '테스트 검색 장애'}),
      });
    });
    await pageA.getByRole('textbox', {name: '장소를 검색해보세요'}).fill('실패하는 검색');
    await pageA.getByRole('button', {name: '검색'}).click();
    await expect(pageA.getByTestId('toast')).toContainText('테스트 검색 장애');
  } finally {
    await Promise.allSettled([contextB.close(), contextA.close()]);
  }
});

test('날짜별 일정·이동 동선·오늘 방문 완료가 두 참여자에게 실시간 동기화된다', async ({browser}) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  await Promise.all([prepareContext(contextA), prepareContext(contextB)]);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    await pageA.goto('/');
    await pageA.getByRole('textbox', {name: '지도 이름'}).fill(`E2E 여행 일정 ${Date.now()}`);
    await pageA.getByRole('button', {name: '지도 생성하기'}).click();
    await expect(pageA).toHaveURL(/\/[0-9a-f-]{36}$/);
    await expect(pageA.getByText('연결됨', {exact: true})).toBeVisible();
    await pageA.getByRole('button', {name: '사용법 닫기'}).last().click();

    await pageB.goto(pageA.url());
    await expect(pageB.getByText('연결됨', {exact: true})).toBeVisible();
    await pageB.getByRole('button', {name: '사용법 닫기'}).last().click();
    await expect(pageA.getByText('2명 참여 중', {exact: true})).toBeVisible();

    await pageA.getByRole('textbox', {name: '장소를 검색해보세요'}).fill('부산 여행 코스');
    await pageA.getByRole('button', {name: '검색'}).click();
    const results = pageA.getByTestId('search-result');
    await expect(results).toHaveCount(5);

    for (const index of [0, 1]) {
      const traceResponse = pageA.waitForResponse(
        response => response.url().endsWith('/pins') && response.request().method() === 'POST',
      );
      await results.nth(index).click();
      expect((await traceResponse).ok()).toBe(true);
      await pageA.getByRole('button', {name: '여행 후보에 추가'}).click();
      await pageA.getByRole('button', {name: '갈 곳', exact: true}).click();
      await pageA.locator('.pin-detail-sheet').getByRole('button', {name: '닫기', exact: true}).click();
    }
    await expect(pageB.getByTestId('place-group-selected').getByTestId('place-board-card')).toHaveCount(2);

    await pageA.getByTestId('trip-planner-toggle').click();
    await pageB.getByTestId('trip-planner-toggle').click();
    await expect(pageA.getByTestId('trip-planner')).toBeVisible();
    await expect(pageB.getByTestId('trip-planner')).toBeVisible();

    const startDate = localISODate();
    const endDate = localISODate(1);
    await pageA.getByLabel('여행 시작일').fill(startDate);
    await pageA.getByLabel('여행 종료일').fill(endDate);
    const scheduleResponse = pageA.waitForResponse(
      response => response.url().endsWith('/schedule') && response.request().method() === 'PATCH',
    );
    await pageA.getByTestId('trip-dates-save').click();
    expect((await scheduleResponse).ok()).toBe(true);
    await expect(pageB.getByLabel('여행 시작일')).toHaveValue(startDate);
    await expect(pageB.getByTestId('trip-date-tab')).toHaveCount(2);

    await pageA.getByTestId('trip-unscheduled-tab').click();
    for (const remaining of [1, 0]) {
      const planningResponse = pageA.waitForResponse(
        response => /\/api\/pins\/\d+\/planning$/.test(response.url()) && response.request().method() === 'PATCH',
      );
      await pageA
        .getByRole('combobox', {name: /날짜 선택$/})
        .first()
        .selectOption(startDate);
      expect((await planningResponse).ok()).toBe(true);
      await expect(pageA.getByTestId('trip-place-card')).toHaveCount(remaining);
    }

    await pageA.locator(`[data-testid="trip-date-tab"][data-date="${startDate}"]`).click();
    await expect(pageA.getByTestId('trip-place-card')).toHaveCount(2);
    await expect(pageA.getByTestId('trip-route-layer')).toHaveAttribute('data-point-count', '2');
    if (useMapStub) await expect(pageA.getByTestId('trip-route-overlay')).toBeVisible();

    await pageB.locator(`[data-testid="trip-date-tab"][data-date="${startDate}"]`).click();
    await expect(pageB.getByTestId('trip-place-card')).toHaveCount(2);
    await expect(pageB.getByTestId('trip-route-layer')).toHaveAttribute('data-point-count', '2');

    const completeResponse = pageA.waitForResponse(
      response => /\/api\/pins\/\d+\/planning$/.test(response.url()) && response.request().method() === 'PATCH',
    );
    await pageA
      .getByRole('button', {name: /방문 완료$/})
      .first()
      .click();
    expect((await completeResponse).ok()).toBe(true);
    await expect(pageB.getByRole('button', {name: /방문 완료 취소$/})).toHaveCount(1);
    await expect(pageB.getByTestId('today-trip-summary')).toContainText('1/2');
    await expect(pageB.getByTestId('today-trip-summary')).toContainText('다음 장소');
  } finally {
    await Promise.allSettled([contextB.close(), contextA.close()]);
  }
});

test('모바일에서는 검색·보드·현위치 조작부가 겹치지 않고 여행 중에도 쓸 수 있다', async ({browser}) => {
  const context = await browser.newContext({
    viewport: {width: 375, height: 667},
    geolocation: {latitude: 37.5665, longitude: 126.978},
    permissions: ['geolocation'],
  });
  await prepareContext(context);
  const page = await context.newPage();

  try {
    await page.goto('/');
    await page.getByRole('textbox', {name: '지도 이름'}).fill(`E2E 모바일 레이아웃 ${Date.now()}`);
    await page.getByRole('button', {name: '지도 생성하기'}).click();
    await expect(page).toHaveURL(/\/[0-9a-f-]{36}$/);
    await expect(page.getByText('연결됨', {exact: true})).toBeVisible();

    await expect(page.getByTestId('board-guide')).toBeVisible();
    await page.getByRole('button', {name: '사용법 닫기'}).last().click();
    await expect(page.getByTestId('board-guide')).toHaveCount(0);

    await page.getByTestId('trip-planner-toggle').click();
    const tripPlanner = page.getByTestId('trip-planner');
    await expect(tripPlanner).toBeVisible();
    await expect(page.locator('.search-panel')).toBeHidden();
    await expect(page.locator('.place-board-toggle')).toBeHidden();
    await expect(page.getByTestId('pin-filter')).toBeHidden();
    await expect(page.getByTestId('current-location')).toBeHidden();
    const tripPlannerBounds = await tripPlanner.boundingBox();
    expect(tripPlannerBounds).not.toBeNull();
    expect(tripPlannerBounds!.x).toBeGreaterThanOrEqual(0);
    expect(tripPlannerBounds!.x + tripPlannerBounds!.width).toBeLessThanOrEqual(375);
    expect(tripPlannerBounds!.y + tripPlannerBounds!.height).toBeLessThanOrEqual(667);
    await tripPlanner.getByRole('button', {name: '여행 일정 닫기'}).click();

    await page.getByTestId('current-location').click();
    await expect(page.getByTestId('toast')).toContainText('현재 위치로 지도를 옮겼어요');
    if (useMapStub) await expect(page.getByTestId('current-location-overlay')).toBeVisible();

    const searchToggle = page.getByTestId('search-panel-toggle');
    await expect(searchToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('textbox', {name: '장소를 검색해보세요'})).toHaveCount(0);
    await searchToggle.click();
    await expect(searchToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('textbox', {name: '장소를 검색해보세요'})).toBeVisible();
    await expect(page.locator('.place-board-toggle')).toBeHidden();
    await expect(page.getByTestId('pin-filter')).toBeHidden();
    await expect(page.getByTestId('current-location')).toBeHidden();
    await page.getByRole('textbox', {name: '장소를 검색해보세요'}).fill('을지로 맛집');
    await page.getByRole('button', {name: '검색'}).click();
    const mobileResults = page.getByTestId('search-result');
    await expect(mobileResults).toHaveCount(5);
    await mobileResults.last().scrollIntoViewIfNeeded();
    const searchBounds = await page.locator('.search-panel').boundingBox();
    const lastResultBounds = await mobileResults.last().boundingBox();
    expect(searchBounds).not.toBeNull();
    expect(lastResultBounds).not.toBeNull();
    expect(lastResultBounds!.y + lastResultBounds!.height).toBeLessThanOrEqual(searchBounds!.y + searchBounds!.height);

    await mobileResults.first().scrollIntoViewIfNeeded();
    await mobileResults.first().click();
    await expect(page.locator('.pin-detail-sheet')).toBeVisible();
    await expect(page.locator('.search-panel')).toBeHidden();
    await expect(page.locator('.place-board')).toBeHidden();
    await expect(page.locator('.place-board-toggle')).toBeHidden();
    await expect(page.getByTestId('pin-filter')).toBeHidden();
    await expect(page.getByTestId('current-location')).toBeHidden();
    await page.locator('.pin-detail-sheet').getByRole('button', {name: '닫기', exact: true}).click();
    await expect(page.locator('.search-panel')).toBeVisible();

    await searchToggle.click();
    await expect(page.getByTestId('current-location')).toBeVisible();

    const legendToggle = page.getByTestId('pin-legend-toggle');
    await legendToggle.click();
    const legend = page.getByRole('region', {name: '핀 색상 안내'});
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('갈 곳부터 무지개 순서예요');
    await expect(legend).toContainText('갈 곳');
    await expect(legend).toContainText('유력 후보');
    await expect(legend).toContainText('둘러본 장소');
    await legendToggle.click();

    const layout = await page.evaluate(() => {
      const pinFilter = document.querySelector<HTMLElement>('.pin-layer-filter');
      const placeToggle = document.querySelector<HTMLElement>('.place-board-toggle');
      const pinLegend = document.querySelector<HTMLElement>('.pin-legend');
      if (!pinFilter || !placeToggle || !pinLegend) throw new Error('지도 조작부를 찾지 못했습니다.');

      const rect = (element: HTMLElement) => {
        const bounds = element.getBoundingClientRect();
        return {
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          left: bounds.left,
        };
      };
      const labelLineHeights = [pinFilter, placeToggle].flatMap(control =>
        [...control.querySelectorAll<HTMLElement>('button > span:last-child > *')].map(element =>
          Number.parseFloat(getComputedStyle(element).lineHeight),
        ),
      );
      const legalElements = [...document.querySelectorAll<HTMLElement>('span')].filter(element => {
        const text = element.textContent?.trim();
        return text === '© NAVER Corp.' || /^\d+(?:m|km)$/.test(text ?? '');
      });

      return {
        viewport: {width: innerWidth, height: innerHeight},
        scrollWidth: document.documentElement.scrollWidth,
        pinFilter: rect(pinFilter),
        placeToggle: rect(placeToggle),
        pinLegend: rect(pinLegend),
        labelLineHeights,
        legalElements: legalElements.map(rect),
      };
    });

    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewport.width);
    expect(layout.pinFilter.right).toBeLessThan(layout.placeToggle.left);
    expect(layout.viewport.height - layout.pinFilter.bottom).toBeGreaterThanOrEqual(24);
    expect(layout.viewport.height - layout.placeToggle.bottom).toBeGreaterThanOrEqual(24);
    expect(layout.pinLegend.bottom).toBeLessThan(layout.pinFilter.top);
    expect(layout.labelLineHeights.every(lineHeight => lineHeight > 0)).toBe(true);
    for (const legalElement of layout.legalElements) {
      const overlapsPin =
        legalElement.left < layout.pinFilter.right &&
        legalElement.right > layout.pinFilter.left &&
        legalElement.top < layout.pinFilter.bottom &&
        legalElement.bottom > layout.pinFilter.top;
      const overlapsPlace =
        legalElement.left < layout.placeToggle.right &&
        legalElement.right > layout.placeToggle.left &&
        legalElement.top < layout.placeToggle.bottom &&
        legalElement.bottom > layout.placeToggle.top;
      expect(overlapsPin || overlapsPlace).toBe(false);
    }

    await page.locator('.place-board-toggle').click();
    const board = page.getByTestId('place-board');
    await expect(board).toBeVisible();
    await expect(page.locator('.search-panel')).toBeHidden();
    await expect(page.getByTestId('current-location')).toBeHidden();
    const panelGap = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.place-board');
      const toggle = document.querySelector<HTMLElement>('.place-board-toggle');
      if (!panel || !toggle) throw new Error('장소 보드 레이아웃을 찾지 못했습니다.');
      return toggle.getBoundingClientRect().top - panel.getBoundingClientRect().bottom;
    });
    expect(panelGap).toBeGreaterThanOrEqual(10);
  } finally {
    await context.close();
  }
});
