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

const CREATE_USER_RESPONSE = {
  user: {id: 'user-1', nickname: '용감한 사자', color: '#8f2bf3'},
  token: 'token-1',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
}

describe('identity', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn());
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ensureIdentity는 저장된 identity가 없으면 POST /api/users로 새로 발급받아 저장한다', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(jsonResponse(201, CREATE_USER_RESPONSE));

    const {ensureIdentity} = await import('./identity');
    const identity = await ensureIdentity();

    expect(identity).toEqual({user: CREATE_USER_RESPONSE.user, token: CREATE_USER_RESPONSE.token});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toContain('/api/users');
    expect(JSON.parse(storage.getItem('ptg.identity')!)).toEqual(identity);
  });

  it('ensureIdentity는 저장된 identity가 있으면 네트워크 호출 없이 그대로 반환한다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: CREATE_USER_RESPONSE.user, token: 'stored-token'}));
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;

    const {ensureIdentity} = await import('./identity');
    const identity = await ensureIdentity();

    expect(identity.token).toBe('stored-token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ensureIdentity는 손상된 JSON을 missing으로 취급해 새로 발급받는다', async () => {
    storage.setItem('ptg.identity', '{not-json');
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(jsonResponse(201, CREATE_USER_RESPONSE));

    const {ensureIdentity} = await import('./identity');
    const identity = await ensureIdentity();

    expect(identity.token).toBe(CREATE_USER_RESPONSE.token);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reissueIdentity(401 재발급 경로)는 저장된 identity를 지우고 새로 발급받는다', async () => {
    storage.setItem('ptg.identity', JSON.stringify({user: CREATE_USER_RESPONSE.user, token: 'stale-token'}));
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(jsonResponse(201, CREATE_USER_RESPONSE));

    const {reissueIdentity} = await import('./identity');
    const identity = await reissueIdentity();

    expect(identity.token).toBe(CREATE_USER_RESPONSE.token);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem('ptg.identity')!).token).toBe(CREATE_USER_RESPONSE.token);
  });

  it('발급 실패 시 서버 에러 메시지를 담은 ApiError를 던진다', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(jsonResponse(500, {error: '유저 생성에 실패했습니다'}));

    const {ensureIdentity} = await import('./identity');
    await expect(ensureIdentity()).rejects.toThrow('유저 생성에 실패했습니다');
  });

  it('동시 호출은 하나의 발급 요청으로 합쳐진다', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    fetchMock.mockResolvedValueOnce(jsonResponse(201, CREATE_USER_RESPONSE));

    const {ensureIdentity} = await import('./identity');
    const [a, b] = await Promise.all([ensureIdentity(), ensureIdentity()]);

    expect(a).toEqual(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
