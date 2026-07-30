'use client';

import {useEffect, useRef, useState} from 'react';
import type {Pin} from '@pin-to-gather/protocol';
import {Text} from '@pin-to-gather/ui';
import {usePins} from '@/hooks/usePins';

export interface PinLayerProps {
  /** NaverMap의 onReady에서 전달받은 지도 인스턴스. 준비 전에는 null. */
  map: naver.maps.Map | null;
  boardUuid: string;
  /** 마커 클릭 시 최신 핀 데이터로 호출된다(상세 시트를 여는 용도). */
  onSelectPin: (pin: Pin) => void;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** trace는 반투명·점선, pinned는 불투명·실선. 즐겨찾기가 하나라도 있으면 배지를 붙인다. */
function pinIconHtml(pin: Pin): string {
  const isPinned = pin.state === 'pinned';
  const badge =
    pin.favoriteCount > 0
      ? `<span style="position:absolute;top:-8px;right:-10px;padding:0 4px;border-radius:8px;background:#fff;font-size:10px;line-height:14px;box-shadow:0 0 0 1px rgba(0,0,0,0.1);">⭐${pin.favoriteCount}</span>`
      : '';
  return (
    `<div style="position:relative;opacity:${isPinned ? 1 : 0.55};" title="${escapeHtml(pin.place.name)}">` +
    `<div style="width:18px;height:18px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);` +
    `background:${isPinned ? '#f2006d' : '#929195'};border:2px ${isPinned ? 'solid' : 'dashed'} #ffffff;` +
    `box-shadow:0 0 0 1px rgba(0,0,0,0.15);"></div>` +
    `${badge}</div>`
  );
}

/**
 * 핀 마커를 지도 위에 그린다(usePins → TanStack Query 캐시가 소스). 기존 마커는 위치/아이콘만
 * 갱신하고, 클릭 리스너는 pinsByIdRef를 통해 항상 최신 핀을 참조한다(마커 재생성 없이도 최신
 * state/favoriteCount로 상세 시트가 열리도록).
 */
export function PinLayer({map, boardUuid, onSelectPin}: PinLayerProps) {
  const {pins} = usePins(boardUuid);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const visiblePins = pinnedOnly ? pins.filter(pin => pin.state === 'pinned') : pins;

  const pinsByIdRef = useRef(new Map<number, Pin>());
  const onSelectPinRef = useRef(onSelectPin);
  onSelectPinRef.current = onSelectPin;

  const markersRef = useRef(new Map<number, naver.maps.Marker>());
  const listenersRef = useRef(new Map<number, naver.maps.MapEventListener>());

  useEffect(() => {
    pinsByIdRef.current = new Map(visiblePins.map(pin => [pin.id, pin]));

    if (!map) return;
    const markers = markersRef.current;
    const listeners = listenersRef.current;
    const visibleIds = new Set(visiblePins.map(pin => pin.id));

    for (const [id, marker] of markers) {
      if (!visibleIds.has(id)) {
        const listener = listeners.get(id);
        if (listener) naver.maps.Event.removeListener(listener);
        marker.setMap(null);
        markers.delete(id);
        listeners.delete(id);
      }
    }

    for (const pin of visiblePins) {
      const position = new naver.maps.LatLng(pin.place.location.lat, pin.place.location.lng);
      const icon = {content: pinIconHtml(pin), anchor: new naver.maps.Point(9, 18)};
      const existing = markers.get(pin.id);
      if (existing) {
        existing.setPosition(position);
        existing.setIcon(icon);
        continue;
      }
      const marker = new naver.maps.Marker({map, position, icon, zIndex: pin.state === 'pinned' ? 150 : 100});
      const listener = naver.maps.Event.addListener(marker, 'click', () => {
        const latest = pinsByIdRef.current.get(pin.id);
        if (latest) onSelectPinRef.current(latest);
      });
      markers.set(pin.id, marker);
      listeners.set(pin.id, listener);
    }
  }, [map, visiblePins]);

  // 언마운트 시 지도에 남은 마커/리스너를 모두 제거한다.
  useEffect(() => {
    const markers = markersRef.current;
    const listeners = listenersRef.current;
    return () => {
      for (const listener of listeners.values()) naver.maps.Event.removeListener(listener);
      listeners.clear();
      for (const marker of markers.values()) marker.setMap(null);
      markers.clear();
    };
  }, []);

  return (
    <div style={{position: 'fixed', right: 16, bottom: 16, zIndex: 10}}>
      <button
        type="button"
        onClick={() => setPinnedOnly(value => !value)}
        style={{
          padding: '8px 14px',
          borderRadius: 999,
          border: 'none',
          background: pinnedOnly ? '#18171B' : 'rgba(255,255,255,0.92)',
          boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          cursor: 'pointer',
        }}
      >
        <Text textSize="caption" textColor={pinnedOnly ? 'white' : 'darkGray'}>
          {pinnedOnly ? '전체 보기' : '핀만 보기'}
        </Text>
      </button>
    </div>
  );
}
