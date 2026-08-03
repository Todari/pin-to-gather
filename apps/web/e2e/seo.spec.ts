import {expect, test} from '@playwright/test';

test('랜딩 SEO 메타데이터와 구조화 데이터가 제공된다', async ({page}) => {
  await page.goto('/');

  await expect(page).toHaveTitle('친구들과 함께 만드는 여행 계획 지도 | 핀투게더');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /실시간 여행 계획 지도/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://pintogather.todari.dev');
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /핀투게더/);
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);

  const structuredData = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').first().textContent()) ?? '{}',
  ) as {'@graph'?: Array<Record<string, unknown>>};
  const graph = structuredData['@graph'] ?? [];
  const webSite = graph.find(item => item['@type'] === 'WebSite');
  const application = graph.find(item => item['@type'] === 'WebApplication');
  expect(webSite).toMatchObject({name: '핀투게더', alternateName: 'Pin To Gather'});
  expect(application).toMatchObject({
    applicationCategory: 'TravelApplication',
    isAccessibleForFree: true,
  });
});

test('robots·sitemap·공유 이미지·브랜드 아이콘이 검색엔진과 링크 공유에 제공된다', async ({request}) => {
  const [robots, sitemap, openGraphImage, favicon, icon, appleIcon, manifest, llms] = await Promise.all([
    request.get('/robots.txt'),
    request.get('/sitemap.xml'),
    request.get('/opengraph-image'),
    request.get('/favicon.ico'),
    request.get('/icon.svg'),
    request.get('/apple-icon.png'),
    request.get('/manifest.webmanifest'),
    request.get('/llms.txt'),
  ]);

  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toContain('Sitemap: https://pintogather.todari.dev/sitemap.xml');

  expect(sitemap.ok()).toBe(true);
  const sitemapText = await sitemap.text();
  expect(sitemapText).toContain('<loc>https://pintogather.todari.dev</loc>');
  expect(sitemapText).not.toMatch(/\/[0-9a-f-]{36}<\/loc>/);

  expect(openGraphImage.ok()).toBe(true);
  expect(openGraphImage.headers()['content-type']).toContain('image/png');

  expect(favicon.ok()).toBe(true);
  expect(favicon.headers()['content-type']).toContain('image');
  expect(icon.ok()).toBe(true);
  expect(icon.headers()['content-type']).toContain('image/svg+xml');
  expect(appleIcon.ok()).toBe(true);
  expect(appleIcon.headers()['content-type']).toContain('image/png');

  expect(manifest.ok()).toBe(true);
  const manifestBody = (await manifest.json()) as {name?: string; icons?: unknown[]};
  expect(manifestBody.name).toContain('핀투게더');
  expect(manifestBody.icons).toHaveLength(2);

  expect(llms.ok()).toBe(true);
  expect(llms.headers()['content-type']).toContain('text/plain');
  expect(await llms.text()).toContain('# 핀투게더 (Pin To Gather)');
});
