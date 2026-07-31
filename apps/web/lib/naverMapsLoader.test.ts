import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  NAVER_MAPS_READY_CALLBACK,
  buildNaverMapsScriptUrl,
  loadNaverMapsScript,
  resetNaverMapsLoaderForTest,
  subscribeNaverMapsAuthFailure,
} from './naverMapsLoader';

class FakeScriptElement {
  id = '';
  src = '';
  async = false;
  removed = false;
  private listeners: Record<string, Array<() => void>> = {};

  addEventListener(type: string, cb: () => void): void {
    (this.listeners[type] ??= []).push(cb);
  }

  emit(type: string): void {
    (this.listeners[type] ?? []).forEach(cb => cb());
  }

  remove(): void {
    this.removed = true;
  }
}

async function completeSdkLoad() {
  vi.stubGlobal('naver', {maps: {}});
  const callback = (globalThis as Record<string, unknown>)[NAVER_MAPS_READY_CALLBACK];
  if (typeof callback !== 'function') throw new Error('지도 준비 콜백이 등록되지 않았습니다');
  callback();
  await vi.advanceTimersByTimeAsync(800);
}

function stubDocument() {
  const created: FakeScriptElement[] = [];
  const appended: FakeScriptElement[] = [];
  vi.stubGlobal('document', {
    getElementById: (id: string) => appended.find(el => el.id === id && !el.removed) ?? null,
    createElement: () => {
      const el = new FakeScriptElement();
      created.push(el);
      return el;
    },
    head: {
      appendChild: (el: FakeScriptElement) => {
        appended.push(el);
      },
    },
  });
  return {created, appended};
}

describe('buildNaverMapsScriptUrl', () => {
  it('ncpClientId로 스크립트 URL을 조립한다', () => {
    expect(buildNaverMapsScriptUrl('abc123')).toBe(
      'https://oapi.map.naver.com/openapi/v3/maps.js?ncpClientId=abc123&callback=ptgNaverMapsReady',
    );
  });

  it('URL에 안전하지 않은 문자가 섞인 키는 인코딩한다', () => {
    expect(buildNaverMapsScriptUrl('a b&c')).toBe(
      'https://oapi.map.naver.com/openapi/v3/maps.js?ncpClientId=a%20b%26c&callback=ptgNaverMapsReady',
    );
  });
});

describe('loadNaverMapsScript', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetNaverMapsLoaderForTest();
    vi.stubGlobal('naver', undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('두 번 호출해도 스크립트는 한 번만 주입한다(중복 주입 가드)', async () => {
    const {created, appended} = stubDocument();

    const first = loadNaverMapsScript('key-1');
    const second = loadNaverMapsScript('key-1');

    expect(second).toBe(first);
    expect(created).toHaveLength(1);
    expect(appended).toHaveLength(1);

    await completeSdkLoad();
    await expect(first).resolves.toBeUndefined();
  });

  it('DOM에 이미 주입된 스크립트가 있으면 재사용하고 새로 만들지 않는다', async () => {
    const existing = new FakeScriptElement();
    vi.stubGlobal('document', {
      getElementById: () => existing,
      createElement: () => {
        throw new Error('이미 스크립트가 있는데 새로 만들면 안 된다');
      },
      head: {appendChild: vi.fn()},
    });

    const promise = loadNaverMapsScript('key-1');
    await completeSdkLoad();
    await expect(promise).resolves.toBeUndefined();
  });

  it('준비 콜백 시점에 SDK 전역이 아직 없으면 생성될 때까지 기다린다', async () => {
    stubDocument();
    const promise = loadNaverMapsScript('key-1');
    const callback = (globalThis as Record<string, unknown>)[NAVER_MAPS_READY_CALLBACK];

    expect(callback).toBeTypeOf('function');
    if (typeof callback === 'function') callback();
    vi.stubGlobal('naver', {maps: {}});
    await vi.advanceTimersByTimeAsync(800);

    await expect(promise).resolves.toBeUndefined();
  });

  it('naver.maps가 이미 전역에 존재하면 주입 없이 즉시 resolve한다', async () => {
    vi.stubGlobal('naver', {maps: {}});
    vi.stubGlobal('document', {
      getElementById: () => {
        throw new Error('이미 로드된 상태에서는 DOM을 조회하면 안 된다');
      },
      createElement: () => {
        throw new Error('이미 로드된 상태에서는 스크립트를 새로 만들면 안 된다');
      },
      head: {appendChild: vi.fn()},
    });

    await expect(loadNaverMapsScript('key-1')).resolves.toBeUndefined();
  });

  it('로드 실패 시 에러로 reject하고, 이후 재호출하면 재시도한다', async () => {
    const {created} = stubDocument();

    const first = loadNaverMapsScript('key-1');
    created[0]!.emit('error');
    await expect(first).rejects.toThrow('네이버 지도 스크립트를 불러오지 못했습니다');

    // 실패 후 모듈 상태가 리셋되어 재호출 시 새 스크립트를 다시 주입한다
    await Promise.resolve();
    const second = loadNaverMapsScript('key-1');
    expect(second).not.toBe(first);
    expect(created).toHaveLength(2);
    await completeSdkLoad();
    await expect(second).resolves.toBeUndefined();
  });

  it('지도 API 인증 실패를 명시적인 에러로 변환하고 스크립트를 제거한다', async () => {
    const {created} = stubDocument();
    const promise = loadNaverMapsScript('key-1');
    const authFailure = (globalThis as Record<string, unknown>).navermap_authFailure;

    expect(authFailure).toBeTypeOf('function');
    if (typeof authFailure === 'function') authFailure();

    await expect(promise).rejects.toThrow('네이버 지도 API 인증에 실패했습니다');
    expect(created[0]!.removed).toBe(true);
  });

  it('SDK 로드 완료 뒤 지도 생성 중 발생한 인증 실패도 구독자에게 전달한다', async () => {
    const {created} = stubDocument();
    const listener = vi.fn();
    const unsubscribe = subscribeNaverMapsAuthFailure(listener);
    const promise = loadNaverMapsScript('key-1');

    await completeSdkLoad();
    await expect(promise).resolves.toBeUndefined();

    const authFailure = (globalThis as Record<string, unknown>).navermap_authFailure;
    expect(authFailure).toBeTypeOf('function');
    if (typeof authFailure === 'function') authFailure();

    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({message: expect.stringContaining('네이버 지도 API 인증에 실패했습니다')}),
    );
    expect(created[0]!.removed).toBe(true);
    unsubscribe();
  });
});
