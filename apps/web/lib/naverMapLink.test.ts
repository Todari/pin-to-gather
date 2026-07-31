import {describe, expect, it} from 'vitest';
import {buildNaverMapLink, buildNaverRouteLink} from './naverMapLink';

describe('buildNaverMapLink', () => {
  it('네이버 상세 URL이 있으면 HTTPS로 정규화해 사용한다', () => {
    expect(
      buildNaverMapLink({
        name: '카페 온도',
        address: '서울 성동구',
        naverUrl: 'http://map.naver.com/p/entry/place/123?c=15.00,0,0,0,dh',
      }),
    ).toBe('https://map.naver.com/p/entry/place/123?c=15.00,0,0,0,dh');
  });

  it('상세 URL이 없으면 과도한 주소를 붙이지 않고 장소명만 검색한다', () => {
    expect(buildNaverMapLink({name: '카페 온도', address: '서울 성동구'})).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent('카페 온도')}`,
    );
  });

  it('네이버가 아닌 URL이나 안전하지 않은 URL은 사용하지 않는다', () => {
    for (const naverUrl of ['https://example.com/phishing', 'javascript:alert(1)', 'not-a-url']) {
      expect(buildNaverMapLink({name: '안전 카페', address: '서울', naverUrl})).toBe(
        `https://map.naver.com/p/search/${encodeURIComponent('안전 카페')}`,
      );
    }
  });

  it('장소명이 비어 있으면 주소를 검색어로 사용한다', () => {
    expect(buildNaverMapLink({name: ' ', address: '서울 성동구 연무장길 1'})).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent('서울 성동구 연무장길 1')}`,
    );
  });
});

describe('buildNaverRouteLink', () => {
  const place = {name: '비아트 성수', location: {lat: 37.5432, lng: 127.0557}};

  it('현재 위치에서 목적지까지 대중교통 길찾기 URL Scheme을 만든다', () => {
    const url = buildNaverRouteLink(place);
    const parsed = new URL(url);
    expect(`${parsed.protocol}//${parsed.host}${parsed.pathname}`).toBe('nmap://route/public');
    expect(parsed.searchParams.get('dlat')).toBe('37.5432');
    expect(parsed.searchParams.get('dlng')).toBe('127.0557');
    expect(parsed.searchParams.get('dname')).toBe('비아트 성수');
    expect(parsed.searchParams.get('appname')).toBe('https://pintogather.todari.dev');
  });

  it('도보 길찾기 모드를 지원한다', () => {
    expect(buildNaverRouteLink(place, 'walk')).toContain('nmap://route/walk?');
  });
});
