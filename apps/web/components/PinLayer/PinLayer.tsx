'use client';

import {useEffect, useRef, useState} from 'react';
import type {Pin} from '@pin-to-gather/protocol';
import {PIN_COLORS} from '@pin-to-gather/ui';
import {usePins} from '@/hooks/usePins';
import {MAP_LAYERS, UI_LAYERS} from '@/lib/layers';
import {PLACE_BUCKET_COLORS, PLACE_BUCKETS, bucketLabel} from '@/lib/placePlanning';

const {ink, cobalt, butter, white} = PIN_COLORS;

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

/** trace는 흰색 점선, pinned는 보드 상태의 스펙트럼 색을 쓴다. */
function pinIconHtml(pin: Pin): string {
  const isPinned = pin.state === 'pinned';
  const markerColor = isPinned ? PLACE_BUCKET_COLORS[pin.bucket] : white;
  const markerDescription = isPinned ? bucketLabel(pin.bucket) : '둘러본 장소';
  const savedBy = pin.savedBy ? ` · ${pin.savedBy.nickname} 저장` : '';
  const badge =
    pin.favoriteCount > 0
      ? `<span style="position:absolute;top:-10px;right:-15px;min-width:20px;padding:2px 4px;border:2px solid ${ink};border-radius:3px;background:${butter};color:${ink};font-size:9px;font-weight:900;line-height:12px;text-align:center;box-shadow:2px 2px 0 ${ink};">★${pin.favoriteCount}</span>`
      : '';
  return (
    `<div data-testid="pin-marker" data-pin-state="${pin.state}" data-pin-bucket="${pin.bucket}" style="position:relative;display:flex;width:32px;height:42px;flex-direction:column;align-items:center;opacity:${isPinned ? 1 : 0.78};" title="${escapeHtml(`${pin.place.name} · ${markerDescription}${savedBy}`)}">` +
    `<div style="display:grid;width:28px;height:28px;place-items:center;border:2px ${isPinned ? 'solid' : 'dashed'} ${ink};border-radius:5px;background:${markerColor};box-shadow:3px 3px 0 ${ink};">` +
    `<span style="display:block;width:9px;height:9px;border:2px solid ${ink};border-radius:50%;background:${white};"></span>` +
    `</div>` +
    `<span style="display:block;width:3px;height:12px;background:${ink};"></span>` +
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
  const [legendOpen, setLegendOpen] = useState(false);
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
      const icon = {content: pinIconHtml(pin), anchor: new naver.maps.Point(16, 42)};
      const existing = markers.get(pin.id);
      if (existing) {
        existing.setPosition(position);
        existing.setIcon(icon);
        continue;
      }
      const marker = new naver.maps.Marker({
        map,
        position,
        icon,
        zIndex: pin.state === 'pinned' ? MAP_LAYERS.pinnedPin : MAP_LAYERS.tracePin,
      });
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
    <>
      <div
        className="pin-legend"
        style={{
          position: 'fixed',
          left: 16,
          bottom: 'calc(28px + env(safe-area-inset-bottom))',
          zIndex: UI_LAYERS.legend,
        }}
      >
        {legendOpen ? (
          <span
            id="pin-color-legend"
            role="region"
            aria-label="핀 색상 안내"
            style={{
              position: 'absolute',
              bottom: 'calc(100% + 9px)',
              left: 0,
              display: 'grid',
              width: 178,
              gap: 7,
              padding: 11,
              border: `2px solid ${ink}`,
              borderRadius: 6,
              background: white,
              boxShadow: `4px 4px 0 ${ink}`,
            }}
          >
            <strong style={{fontSize: 11, fontWeight: 950}}>갈 곳부터 무지개 순서예요</strong>
            <span style={{display: 'grid', gap: 5}}>
              {PLACE_BUCKETS.map(bucket => (
                <span
                  key={bucket.value}
                  style={{display: 'grid', gridTemplateColumns: '22px 1fr', alignItems: 'center', gap: 7}}
                >
                  <span
                    aria-hidden
                    style={{
                      display: 'grid',
                      width: 22,
                      height: 22,
                      placeItems: 'center',
                      border: `2px solid ${ink}`,
                      borderRadius: 4,
                      background: PLACE_BUCKET_COLORS[bucket.value],
                    }}
                  />
                  <span style={{fontSize: 10, fontWeight: 850}}>{bucket.label}</span>
                </span>
              ))}
              <span style={{display: 'grid', gridTemplateColumns: '22px 1fr', alignItems: 'center', gap: 7}}>
                <span
                  aria-hidden
                  style={{
                    display: 'grid',
                    width: 22,
                    height: 22,
                    placeItems: 'center',
                    border: `2px dashed ${ink}`,
                    borderRadius: 4,
                    background: white,
                  }}
                />
                <span style={{fontSize: 10, fontWeight: 850}}>둘러본 장소</span>
              </span>
            </span>
          </span>
        ) : null}
        <button
          type="button"
          data-testid="pin-legend-toggle"
          aria-expanded={legendOpen}
          aria-controls="pin-color-legend"
          onClick={() => setLegendOpen(value => !value)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 10px',
            border: `2px solid ${ink}`,
            borderRadius: 5,
            background: white,
            boxShadow: `4px 4px 0 ${ink}`,
            color: ink,
            cursor: 'pointer',
          }}
        >
          <span aria-hidden style={{display: 'flex', gap: 2}}>
            {PLACE_BUCKETS.map(bucket => (
              <span
                key={bucket.value}
                style={{
                  width: 9,
                  height: 14,
                  border: `1px solid ${ink}`,
                  borderRadius: 2,
                  background: PLACE_BUCKET_COLORS[bucket.value],
                }}
              />
            ))}
          </span>
          <strong style={{fontSize: 10, fontWeight: 900}}>핀 색상 {legendOpen ? '닫기' : '안내'}</strong>
        </button>
      </div>

      <div
        className="pin-layer-filter"
        style={{
          position: 'fixed',
          right: 188,
          bottom: 'calc(28px + env(safe-area-inset-bottom))',
          zIndex: UI_LAYERS.floatingControl,
        }}
      >
        <button
          type="button"
          data-testid="pin-filter"
          aria-pressed={pinnedOnly}
          onClick={() => setPinnedOnly(value => !value)}
          style={{
            display: 'grid',
            gridTemplateColumns: '28px 1fr',
            alignItems: 'center',
            gap: 9,
            minWidth: 146,
            padding: '9px 11px',
            border: `2px solid ${ink}`,
            borderRadius: 5,
            background: pinnedOnly ? cobalt : white,
            boxShadow: `4px 4px 0 ${ink}`,
            color: pinnedOnly ? white : ink,
            cursor: 'pointer',
            textAlign: 'left',
            transition: 'transform 120ms ease, box-shadow 120ms ease',
          }}
        >
          <span
            aria-hidden
            style={{
              display: 'grid',
              width: 26,
              height: 26,
              placeItems: 'center',
              border: `2px solid ${ink}`,
              borderRadius: 3,
              background: pinnedOnly ? cobalt : butter,
              color: pinnedOnly ? white : ink,
              fontSize: 12,
              fontWeight: 950,
            }}
          >
            {pinnedOnly ? 'P' : 'A'}
          </span>
          <span>
            <span
              style={{
                display: 'block',
                marginBottom: 2,
                fontFamily: 'var(--font-geist-mono)',
                fontSize: 8,
                fontWeight: 900,
                lineHeight: 1,
                letterSpacing: '0.08em',
              }}
            >
              PIN LAYER
            </span>
            <strong style={{display: 'block', fontSize: 11, fontWeight: 900, lineHeight: 1.2}}>
              {pinnedOnly ? '전체 보기' : '핀만 보기'} · {visiblePins.length}
            </strong>
          </span>
        </button>
      </div>

      <style>{`
        @media (max-width: 520px) {
          .pin-legend {
            left: 8px !important;
            bottom: calc(90px + env(safe-area-inset-bottom)) !important;
          }

          .pin-layer-filter {
            right: auto !important;
            left: 8px !important;
            bottom: calc(28px + env(safe-area-inset-bottom)) !important;
          }
        }
      `}</style>
    </>
  );
}
