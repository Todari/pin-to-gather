import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {buildNaverMapsScriptUrl, loadNaverMapsScript, resetNaverMapsLoaderForTest} from './naverMapsLoader';

class FakeScriptElement {
  id = '';
  src = '';
  async = false;
  private listeners: Record<string, Array<() => void>> = {};

  addEventListener(type: string, cb: () => void): void {
    (this.listeners[type] ??= []).push(cb);
  }

  emit(type: string): void {
    (this.listeners[type] ?? []).forEach(cb => cb());
  }
}

function stubDocument() {
  const created: FakeScriptElement[] = [];
  const appended: FakeScriptElement[] = [];
  vi.stubGlobal('document', {
    getElementById: () => null,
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
  it('ncpKeyId로 스크립트 URL을 조립한다', () => {
    expect(buildNaverMapsScriptUrl('abc123')).toBe('https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=abc123');
  });

  it('URL에 안전하지 않은 문자가 섞인 키는 인코딩한다', () => {
    expect(buildNaverMapsScriptUrl('a b&c')).toBe(
      'https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=a%20b%26c',
    );
  });
});

describe('loadNaverMapsScript', () => {
  beforeEach(() => {
    resetNaverMapsLoaderForTest();
    vi.stubGlobal('naver', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('두 번 호출해도 스크립트는 한 번만 주입한다(중복 주입 가드)', async () => {
    const {created, appended} = stubDocument();

    const first = loadNaverMapsScript('key-1');
    const second = loadNaverMapsScript('key-1');

    expect(second).toBe(first);
    expect(created).toHaveLength(1);
    expect(appended).toHaveLength(1);

    created[0]!.emit('load');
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
    existing.emit('load');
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
    await new Promise(resolve => setTimeout(resolve, 0));
    const second = loadNaverMapsScript('key-1');
    expect(second).not.toBe(first);
    expect(created).toHaveLength(2);
    created[1]!.emit('load');
    await expect(second).resolves.toBeUndefined();
  });
});
