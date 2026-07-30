import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

describe('throttle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('첫 호출은 즉시 실행된다(leading edge)', async () => {
    const {throttle} = await import('./throttle');
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');

    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('a');
  });

  it('대기 시간 내 여러 번 호출하면 즉시 1회 + 대기 후 마지막 인자로 트레일링 1회, 총 2회 실행된다', async () => {
    const {throttle} = await import('./throttle');
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');
    vi.advanceTimersByTime(30);
    throttled('b');
    vi.advanceTimersByTime(30);
    throttled('c');

    expect(fn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(100);

    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith('c');
  });

  it('대기 시간 동안 추가 호출이 없으면 트레일링 호출은 발생하지 않는다', async () => {
    const {throttle} = await import('./throttle');
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');
    vi.advanceTimersByTime(100);

    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('대기 시간이 지난 뒤 호출하면 새 윈도우로 다시 즉시 실행된다', async () => {
    const {throttle} = await import('./throttle');
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');
    vi.advanceTimersByTime(100);
    throttled('b');

    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith('b');
  });

  it('연속 스트림에서도 윈도우마다 최신 값으로 트레일링 호출이 이어져 마지막 값이 유실되지 않는다', async () => {
    const {throttle} = await import('./throttle');
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(50);
      throttled(`mid-${i}`);
    }
    vi.advanceTimersByTime(100);

    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(fn).toHaveBeenLastCalledWith('mid-4');
  });

  it('cancel 호출 시 예약된 트레일링 호출이 취소된다', async () => {
    const {throttle} = await import('./throttle');
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');
    throttled('b');
    throttled.cancel();
    vi.advanceTimersByTime(200);

    expect(fn).toHaveBeenCalledTimes(1);
  });
});
