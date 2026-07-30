export const config = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8080',
  wsBaseUrl: process.env.NEXT_PUBLIC_WS_BASE_URL ?? 'ws://localhost:8080',
  ncpKeyId: process.env.NEXT_PUBLIC_NCP_KEY_ID ?? '',
} as const;
