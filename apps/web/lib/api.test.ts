import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

describe('apiFetch', () => {
  let storage: MemoryStorage;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storage = new MemoryStorage();
    fetchMock = vi.fn();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('저장된 토큰이 있으면 Authorization 헤더를 자동으로 첨부한다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'tok-1'}));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, {ok: true}));

    const {apiFetch} = await import('./api');
    await apiFetch('/api/boards/board-1');

    const [, init] = fetchMock.mock.calls[0]!;
    const headers = new Headers(init.headers);
    expect(headers.get('Authorization')).toBe('Bearer tok-1');
  });

  it('저장된 토큰이 없으면 먼저 identity를 발급받고 같은 토큰으로 요청한다', async () => {
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      if (input.endsWith('/api/users')) {
        return jsonResponse(201, {user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'fresh'});
      }
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer fresh');
      return jsonResponse(200, {ok: true});
    });

    const {apiFetch} = await import('./api');
    await apiFetch('/api/boards/board-1');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]![0]).toContain('/api/users');
  });

  it('비2xx 응답은 에러 봉투의 한국어 메시지로 ApiError를 던진다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'tok-1'}));
    fetchMock.mockResolvedValueOnce(jsonResponse(400, {error: '제목은 1~100자여야 합니다'}));

    const {apiFetch, ApiError} = await import('./api');
    const failure = apiFetch('/api/boards', {method: 'POST'});
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({message: '제목은 1~100자여야 합니다', status: 400});
  });

  it('에러 본문이 JSON이 아니면 기본 메시지로 던진다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'tok-1'}));
    fetchMock.mockResolvedValue(new Response('internal error', {status: 500}));

    const {apiFetch} = await import('./api');
    await expect(apiFetch('/api/boards')).rejects.toMatchObject({message: '요청을 처리하지 못했습니다', status: 500});
  });

  it('401을 받으면 identity를 재발급받아 1회 재시도한다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'stale'}));

    fetchMock.mockImplementation(async (input: string, init: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (input.endsWith('/api/users')) {
        return jsonResponse(201, {user: {id: 'u2', nickname: 'n2', color: 'c2'}, token: 'fresh'});
      }
      if (headers.get('Authorization') === 'Bearer fresh') {
        return jsonResponse(200, {id: 'board-1'});
      }
      return jsonResponse(401, {error: '유효하지 않은 토큰입니다'});
    });

    const {apiFetch} = await import('./api');
    const result = await apiFetch<{id: string}>('/api/boards/board-1');

    expect(result).toEqual({id: 'board-1'});
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(storage.getItem('ptg.identity')!).token).toBe('fresh');
  });

  it('재시도 후에도 실패하면 ApiError를 던지고 더 재시도하지 않는다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'stale'}));

    fetchMock.mockImplementation(async (input: string) => {
      if (input.endsWith('/api/users')) {
        return jsonResponse(201, {user: {id: 'u2', nickname: 'n2', color: 'c2'}, token: 'fresh'});
      }
      return jsonResponse(401, {error: '유효하지 않은 토큰입니다'});
    });

    const {apiFetch} = await import('./api');
    await expect(apiFetch('/api/boards/board-1')).rejects.toMatchObject({status: 401});
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('WebSocket 부트스트랩과 REST 첫 요청이 겹쳐도 identity를 한 번만 발급한다', async () => {
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      if (input.endsWith('/api/users')) {
        await Promise.resolve();
        return jsonResponse(201, {user: {id: 'u1', nickname: 'n', color: 'c'}, token: 'shared'});
      }
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer shared');
      return jsonResponse(200, {id: 'board-1'});
    });

    const [{ensureIdentity}, {apiFetch}] = await Promise.all([import('./identity'), import('./api')]);
    const [identity, board] = await Promise.all([
      ensureIdentity(),
      apiFetch<{id: string}>('/api/boards/board-1'),
    ]);

    expect(identity.token).toBe('shared');
    expect(board.id).toBe('board-1');
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/api/users'))).toHaveLength(1);
  });
});
