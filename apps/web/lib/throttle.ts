export interface Throttled<Args extends unknown[]> {
  (...args: Args): void;
  cancel(): void;
}

/**
 * 리딩 엣지에 즉시 실행하고, 대기 시간 중 들어온 호출은 마지막 인자로 트레일링 실행을
 * 보장한다(lodash throttle의 {leading:true, trailing:true}와 동일 — 마지막 값 유실 금지).
 * 연속 호출이 이어지는 동안에는 매 윈도우마다 최신 인자로 재실행된다.
 */
export function throttle<Args extends unknown[]>(fn: (...args: Args) => void, waitMs: number): Throttled<Args> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: Args | null = null;

  function startWindow(args: Args): void {
    fn(...args);
    timer = setTimeout(() => {
      timer = null;
      if (pending) {
        const next = pending;
        pending = null;
        startWindow(next);
      }
    }, waitMs);
  }

  function throttled(...args: Args): void {
    if (timer === null) {
      startWindow(args);
    } else {
      pending = args;
    }
  }

  throttled.cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  };

  return throttled;
}
