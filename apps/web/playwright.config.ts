import {defineConfig, devices} from '@playwright/test';

const port = Number(process.env.E2E_WEB_PORT ?? 3100);
const apiPort = Number(process.env.E2E_API_PORT ?? 18080);
const fakePlacesPort = Number(process.env.E2E_FAKE_PLACES_PORT ?? 18090);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${port}`;
const apiBaseURL = `http://localhost:${apiPort}`;
const fakePlacesBaseURL = `http://127.0.0.1:${fakePlacesPort}`;
const databaseURL =
  process.env.E2E_DATABASE_URL ?? 'postgres://pin:pin@localhost:5436/pintogather?sslmode=disable';
const ncpClientId =
  process.env.NEXT_PUBLIC_NCP_CLIENT_ID ?? process.env.NEXT_PUBLIC_NCP_KEY_ID ?? 'e2e-map-stub';
const reuseExistingServer = !process.env.CI;
const useRemoteDeployment = process.env.E2E_REMOTE === '1';

if (
  !useRemoteDeployment &&
  process.env.E2E_REAL_NCP_MAP === '1' &&
  !process.env.NEXT_PUBLIC_NCP_CLIENT_ID &&
  !process.env.NEXT_PUBLIC_NCP_KEY_ID
) {
  throw new Error('E2E_REAL_NCP_MAP=1일 때는 NEXT_PUBLIC_NCP_CLIENT_ID가 필요합니다.');
}

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: {timeout: 15_000},
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? 'line' : 'html',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {...devices['Desktop Chrome']},
    },
  ],
  webServer: useRemoteDeployment
    ? undefined
    : [
        {
          command: 'node e2e/support/fake-places-server.mjs',
          url: `${fakePlacesBaseURL}/healthz`,
          env: {FAKE_PLACES_PORT: String(fakePlacesPort)},
          reuseExistingServer,
          timeout: 30_000,
        },
        {
          command: 'pnpm --dir ../server dev',
          url: `${apiBaseURL}/healthz`,
          env: {
            PORT: String(apiPort),
            DATABASE_URL: databaseURL,
            CORS_ORIGIN: baseURL,
            NAVER_CLIENT_ID: 'e2e-client-id',
            NAVER_CLIENT_SECRET: 'e2e-client-secret',
            PLACES_BASE_URL: fakePlacesBaseURL,
          },
          reuseExistingServer,
          timeout: 120_000,
        },
        {
          command: `pnpm exec next dev --turbopack --port ${port}`,
          url: baseURL,
          env: {
            NEXT_PUBLIC_API_BASE_URL: apiBaseURL,
            NEXT_PUBLIC_WS_BASE_URL: `ws://localhost:${apiPort}`,
            NEXT_PUBLIC_NCP_CLIENT_ID: ncpClientId,
          },
          reuseExistingServer,
          timeout: 120_000,
        },
      ],
});
