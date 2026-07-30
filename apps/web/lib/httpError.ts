/** 서버 에러 봉투({"error": "한국어 메시지"})를 던지는 공용 에러 타입. */
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** 비2xx 응답 본문에서 {error} 메시지를 뽑아낸다. 파싱 실패 시 fallback을 쓴다. */
export async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as {error?: unknown};
    if (typeof body?.error === 'string' && body.error.length > 0) {
      return body.error;
    }
  } catch {
    // 응답 본문이 JSON이 아니면 fallback 메시지를 사용한다
  }
  return fallback;
}
