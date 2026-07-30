export const NAVER_MAPS_SCRIPT_ID = 'ptg-naver-maps-sdk';

/** 네이버 지도(NCP Web Dynamic Map) 스크립트 URL을 조립한다. */
export function buildNaverMapsScriptUrl(ncpKeyId: string): string {
  return `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(ncpKeyId)}`;
}

let loadPromise: Promise<void> | null = null;

/**
 * 네이버 지도 스크립트를 1회만 주입한다. 이미 로드됐거나(naver.maps 존재) 로딩 중인
 * 스크립트가 있으면 새로 만들지 않고 기존 상태/엘리먼트를 재사용한다(중복 주입 가드).
 * 실패하면 모듈 상태를 리셋해 다음 호출에서 재시도할 수 있게 한다.
 */
export function loadNaverMapsScript(ncpKeyId: string): Promise<void> {
  if (typeof naver !== 'undefined' && naver.maps) {
    return Promise.resolve();
  }
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    const onLoad = () => resolve();
    const onError = () => reject(new Error('네이버 지도 스크립트를 불러오지 못했습니다'));

    const existing = document.getElementById(NAVER_MAPS_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', onLoad);
      existing.addEventListener('error', onError);
      return;
    }

    const script = document.createElement('script');
    script.id = NAVER_MAPS_SCRIPT_ID;
    script.src = buildNaverMapsScriptUrl(ncpKeyId);
    script.async = true;
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    document.head.appendChild(script);
  });

  loadPromise.catch(() => {
    loadPromise = null;
  });

  return loadPromise;
}

/** 테스트 전용: 모듈 싱글턴 상태를 리셋한다. */
export function resetNaverMapsLoaderForTest(): void {
  loadPromise = null;
}
