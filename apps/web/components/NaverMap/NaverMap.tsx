'use client';

import {useEffect, useRef} from 'react';
import type {Bounds, LatLng} from '@pin-to-gather/protocol';

/** 기본 중심: 서울시청 인근 */
const DEFAULT_CENTER: LatLng = {lat: 37.5665, lng: 126.978};
const DEFAULT_ZOOM = 12;

export interface NaverMapProps {
  /** 지도 인스턴스 생성 직후 1회 호출된다. */
  onReady?: (map: naver.maps.Map) => void;
  /** 지도 이동/줌 변경 시 호출된다. 스로틀은 호출부(Task 3)의 책임이다. */
  onBoundsChanged?: (bounds: Bounds, zoom: number) => void;
  /** 지도 위 마우스 이동 시 호출된다. 스로틀은 호출부(Task 3)의 책임이다. */
  onMouseMove?: (pos: LatLng) => void;
}

/** naver.maps.Map.getBounds()의 결과에서 {minLat,minLng,maxLat,maxLng}를 뽑아낸다. */
function toProtocolBounds(bounds: naver.maps.Bounds): Bounds {
  const latLngBounds = bounds as naver.maps.LatLngBounds;
  const sw = latLngBounds.getSW();
  const ne = latLngBounds.getNE();
  return {minLat: sw.lat(), minLng: sw.lng(), maxLat: ne.lat(), maxLng: ne.lng()};
}

export function NaverMap({onReady, onBoundsChanged, onMouseMove}: NaverMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // 콜백을 ref에 담아두면 상위가 매 렌더마다 새 함수를 넘겨도 지도 인스턴스를 재생성하지 않는다.
  const callbacksRef = useRef({onReady, onBoundsChanged, onMouseMove});
  callbacksRef.current = {onReady, onBoundsChanged, onMouseMove};

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new naver.maps.Map(container, {
      center: new naver.maps.LatLng(DEFAULT_CENTER.lat, DEFAULT_CENTER.lng),
      zoom: DEFAULT_ZOOM,
    });
    callbacksRef.current.onReady?.(map);

    const boundsListener = map.addListener('bounds_changed', () => {
      callbacksRef.current.onBoundsChanged?.(toProtocolBounds(map.getBounds()), map.getZoom());
    });

    const mouseMoveListener = map.addListener('mousemove', (event: naver.maps.PointerEvent) => {
      const coord = event.coord as naver.maps.LatLng;
      callbacksRef.current.onMouseMove?.({lat: coord.lat(), lng: coord.lng()});
    });

    return () => {
      // NCP 인증 실패 시 SDK가 내부 이벤트 모듈을 먼저 비울 수 있다. 이때 정리 단계의
      // 예외가 라우트 전체를 깨뜨리지 않도록 각 정리를 독립적으로 방어한다.
      try {
        map.removeListener([boundsListener, mouseMoveListener]);
      } catch {
        // SDK가 이미 해제된 상태다.
      }
      try {
        map.destroy();
      } catch {
        // 인증 실패 처리 과정에서 이미 파기된 지도다.
      }
    };
  }, []);

  return <div ref={containerRef} data-testid="naver-map" style={{width: '100%', height: '100%'}} />;
}
