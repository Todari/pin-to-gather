import type {Place} from '@pin-to-gather/protocol';

const NAVER_HOSTS = ['naver.com', 'naver.me'];
const APP_NAME = 'https://pintogather.todari.dev';

export type NaverRouteMode = 'public' | 'walk';

function isTrustedNaverHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return NAVER_HOSTS.some(host => normalized === host || normalized.endsWith(`.${host}`));
}

function trustedDetailURL(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol) || !isTrustedNaverHost(parsed.hostname)) return null;
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * 네이버 지역 검색의 상세 URL을 우선한다. 상세 URL이 없으면 장소명만 검색한다.
 * 전체 도로명 주소까지 한 검색어로 붙이면 네이버 지도에서 동일 업체를 찾지 못하는 경우가 있다.
 */
export function buildNaverMapLink(place: Pick<Place, 'name' | 'address' | 'naverUrl'>): string {
  const detailURL = trustedDetailURL(place.naverUrl);
  if (detailURL) return detailURL;

  const query = place.name.trim() || place.address.trim();
  return `https://map.naver.com/p/search/${encodeURIComponent(query)}`;
}

/**
 * 네이버 지도 앱의 공식 길찾기 URL Scheme. 출발 좌표를 생략하면 네이버 지도 앱이
 * 사용자의 현재 위치를 출발지로 사용한다.
 */
export function buildNaverRouteLink(place: Pick<Place, 'name' | 'location'>, mode: NaverRouteMode = 'public'): string {
  const params = new URLSearchParams({
    dlat: String(place.location.lat),
    dlng: String(place.location.lng),
    dname: place.name,
    appname: APP_NAME,
  });
  return `nmap://route/${mode}?${params.toString()}`;
}
