'use client';

import {useEffect, useMemo, useRef} from 'react';
import type {Pin} from '@pin-to-gather/protocol';
import {PIN_COLORS} from '@pin-to-gather/ui';
import {MAP_LAYERS} from '@/lib/layers';
import {scheduledPinsForDate} from '@/lib/tripSchedule';

const {ink, cobalt, butter} = PIN_COLORS;

export interface TripRouteLayerProps {
  map: naver.maps.Map | null;
  pins: Pin[];
  activeDate: string | null;
}

function orderMarkerHtml(order: number, completed: boolean): string {
  return `<div data-testid="trip-order-marker" style="display:grid;width:25px;height:25px;place-items:center;border:2px solid ${ink};border-radius:50%;background:${completed ? '#49D7AF' : butter};box-shadow:2px 2px 0 ${ink};color:${ink};font-size:10px;font-weight:950;">${completed ? '✓' : order}</div>`;
}

/** 선택한 날짜의 장소를 방문 순서대로 선으로 잇고, 마커 위에 순서 번호를 표시한다. */
export function TripRouteLayer({map, pins, activeDate}: TripRouteLayerProps) {
  const routePins = useMemo(() => (activeDate ? scheduledPinsForDate(pins, activeDate) : []), [activeDate, pins]);
  const polylineRef = useRef<naver.maps.Polyline | null>(null);
  const markersRef = useRef<naver.maps.Marker[]>([]);

  useEffect(() => {
    polylineRef.current?.setMap(null);
    polylineRef.current = null;
    for (const marker of markersRef.current) marker.setMap(null);
    markersRef.current = [];

    if (!map || !activeDate || routePins.length === 0) return;
    const path = routePins.map(pin => new naver.maps.LatLng(pin.place.location.lat, pin.place.location.lng));

    if (path.length > 1) {
      polylineRef.current = new naver.maps.Polyline({
        map,
        path,
        strokeColor: cobalt,
        strokeOpacity: 0.9,
        strokeWeight: 6,
        strokeStyle: 'shortdash',
        zIndex: MAP_LAYERS.tripRoute,
      });
    }
    markersRef.current = routePins.map(
      (pin, index) =>
        new naver.maps.Marker({
          map,
          position: path[index]!,
          icon: {
            content: orderMarkerHtml(index + 1, Boolean(pin.completedAt)),
            anchor: new naver.maps.Point(12, 52),
          },
          zIndex: MAP_LAYERS.tripRoute,
        }),
    );

    return () => {
      polylineRef.current?.setMap(null);
      polylineRef.current = null;
      for (const marker of markersRef.current) marker.setMap(null);
      markersRef.current = [];
    };
  }, [activeDate, map, routePins]);

  return (
    <span
      data-testid="trip-route-layer"
      data-date={activeDate ?? ''}
      data-point-count={routePins.length}
      aria-label={activeDate ? `선택한 날짜의 이동 동선 ${routePins.length}곳` : '표시 중인 이동 동선 없음'}
      style={{position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)'}}
    />
  );
}
