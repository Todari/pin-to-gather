export const NAVER_MAPS_SCRIPT_ID = 'ptg-naver-maps-sdk';
export const NAVER_MAPS_READY_CALLBACK = 'ptgNaverMapsReady';
const NAVER_MAPS_LOAD_TIMEOUT_MS = 15_000;
const NAVER_MAPS_AUTH_ERROR_MESSAGE = '네이버 지도 API 인증에 실패했습니다. NCP Maps 설정을 확인해주세요';

type NaverMapsRuntime = typeof globalThis & {
  ptgNaverMapsReady?: () => void;
  navermap_authFailure?: () => void;
};

type AuthFailureListener = (error: Error) => void;

const authFailureListeners = new Set<AuthFailureListener>();
let authFailureHookInstalled = false;
let previousAuthFailure: (() => void) | undefined;

function handleNaverMapsAuthFailure() {
  try {
    previousAuthFailure?.();
  } finally {
    loadPromise = null;
    document.getElementById(NAVER_MAPS_SCRIPT_ID)?.remove();
    const error = new Error(NAVER_MAPS_AUTH_ERROR_MESSAGE);
    [...authFailureListeners].forEach(listener => listener(error));
  }
}

function ensureNaverMapsAuthFailureHook() {
  if (authFailureHookInstalled) return;
  const runtime = globalThis as NaverMapsRuntime;
  previousAuthFailure = runtime.navermap_authFailure;
  runtime.navermap_authFailure = handleNaverMapsAuthFailure;
  authFailureHookInstalled = true;
}

/**
 * SDK 로드 뒤 지도 인스턴스를 만들 때 비동기로 발생하는 인증 실패까지 구독한다.
 * 로더 Promise가 resolve된 이후에도 감시해야 하므로 전역 훅의 생명주기와 분리한다.
 */
export function subscribeNaverMapsAuthFailure(listener: AuthFailureListener): () => void {
  ensureNaverMapsAuthFailureHook();
  authFailureListeners.add(listener);
  return () => authFailureListeners.delete(listener);
}

/** NCP Maps(신규) Dynamic Map Client ID로 스크립트 URL을 조립한다. 구 AI NAVER API용 ncpClientId 파라미터는 인증이 거부된다. */
export function buildNaverMapsScriptUrl(ncpClientId: string): string {
  return (
    `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(ncpClientId)}` +
    `&callback=${NAVER_MAPS_READY_CALLBACK}`
  );
}

let loadPromise: Promise<void> | null = null;

/**
 * 네이버 지도 스크립트를 1회만 주입한다. 이미 로드됐거나(naver.maps 존재) 로딩 중인
 * 스크립트가 있으면 새로 만들지 않고 기존 상태/엘리먼트를 재사용한다(중복 주입 가드).
 * 실패하면 모듈 상태를 리셋해 다음 호출에서 재시도할 수 있게 한다.
 */
export function loadNaverMapsScript(ncpClientId: string): Promise<void> {
  ensureNaverMapsAuthFailureHook();
  if (typeof naver !== 'undefined' && naver.maps) {
    return Promise.resolve();
  }
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    const runtime = globalThis as NaverMapsRuntime;
    const previousReadyCallback = runtime.ptgNaverMapsReady;
    let settled = false;
    let script: HTMLScriptElement;
    let readinessTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (readinessTimer !== undefined) clearTimeout(readinessTimer);
      runtime.ptgNaverMapsReady = previousReadyCallback;
      unsubscribeAuthFailure();
      callback();
    };

    const waitForSdkReady = () => {
      if (settled) return;
      if (typeof naver !== 'undefined' && naver.maps) {
        finish(resolve);
        return;
      }
      readinessTimer = setTimeout(waitForSdkReady, 25);
    };

    runtime.ptgNaverMapsReady = () => {
      previousReadyCallback?.();
      waitForSdkReady();
    };

    const unsubscribeAuthFailure = subscribeNaverMapsAuthFailure(error => {
      finish(() => reject(error));
    });

    const existing = document.getElementById(NAVER_MAPS_SCRIPT_ID) as HTMLScriptElement | null;
    const shouldAppend = !existing;
    if (existing) {
      script = existing;
    } else {
      script = document.createElement('script');
      script.id = NAVER_MAPS_SCRIPT_ID;
      script.src = buildNaverMapsScriptUrl(ncpClientId);
      script.async = true;
    }

    script.addEventListener('load', waitForSdkReady);
    script.addEventListener('error', () => {
      finish(() => {
        script.remove();
        reject(new Error('네이버 지도 스크립트를 불러오지 못했습니다'));
      });
    });

    const timeoutId = setTimeout(() => {
      finish(() => {
        script.remove();
        reject(new Error('네이버 지도 응답 시간이 초과되었습니다'));
      });
    }, NAVER_MAPS_LOAD_TIMEOUT_MS);

    if (shouldAppend) document.head.appendChild(script);
    else waitForSdkReady();
  });

  loadPromise.catch(() => {
    loadPromise = null;
  });

  return loadPromise;
}

/** 테스트 전용: 모듈 싱글턴 상태를 리셋한다. */
export function resetNaverMapsLoaderForTest(): void {
  loadPromise = null;
  const runtime = globalThis as NaverMapsRuntime;
  delete runtime.ptgNaverMapsReady;
  if (runtime.navermap_authFailure === handleNaverMapsAuthFailure) {
    runtime.navermap_authFailure = previousAuthFailure;
  }
  authFailureListeners.clear();
  authFailureHookInstalled = false;
  previousAuthFailure = undefined;
}
