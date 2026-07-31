export const config = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080',
  wsBaseUrl: process.env.NEXT_PUBLIC_WS_BASE_URL ?? 'ws://localhost:8080',
  // 현재 NCP 애플리케이션은 기존 AI NAVER API 방식의 Client ID다.
  // 배포 환경의 옛 변수명은 한동안 fallback으로 읽어 무중단 전환한다.
  ncpClientId: process.env.NEXT_PUBLIC_NCP_CLIENT_ID ?? process.env.NEXT_PUBLIC_NCP_KEY_ID ?? '',
} as const;
