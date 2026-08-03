import {config} from './config';
import {ApiError, parseErrorMessage} from './httpError';
import {ensureIdentity, getStoredToken, reissueIdentity} from './identity';

export {ApiError} from './httpError';

function buildHeaders(token: string | null, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
}

/**
 * fetch 래퍼: Bearer 토큰을 자동 첨부하고, 비2xx 응답은 에러 봉투({error})를 파싱해
 * 한국어 메시지의 ApiError로 throw한다. 401을 받으면 identity를 재발급받아 1회 재시도한다.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken() ?? (await ensureIdentity()).token;
  let res = await fetch(`${config.apiBaseUrl}${path}`, {
    ...init,
    headers: buildHeaders(token, init.headers),
  });

  if (res.status === 401) {
    const fresh = await reissueIdentity();
    res = await fetch(`${config.apiBaseUrl}${path}`, {
      ...init,
      headers: buildHeaders(fresh.token, init.headers),
    });
  }

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res, '요청을 처리하지 못했습니다'));
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
