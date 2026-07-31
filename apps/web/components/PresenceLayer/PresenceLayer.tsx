'use client';

import {useEffect, useRef} from 'react';
import {useStore} from 'zustand/react';
import type {StoreApi} from 'zustand/vanilla';
import type {User} from '@pin-to-gather/protocol';
import type {PresenceStore} from '@/stores/presence';
import {MAP_LAYERS} from '@/lib/layers';

export interface PresenceLayerProps {
  /** NaverMap의 onReady에서 전달받은 지도 인스턴스. 준비 전에는 null. */
  map: naver.maps.Map | null;
  store: StoreApi<PresenceStore>;
  /** 연결이 끊긴 동안 마지막으로 받은 presence가 오래된 정보임을 시각적으로 표시한다. */
  dimmed?: boolean;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function cursorIconHtml(user: User, dimmed: boolean): string {
  const nickname = escapeHtml(user.nickname);
  return (
    `<div data-testid="remote-cursor" style="display:flex;align-items:center;gap:4px;transform:translate(-4px,-4px);opacity:${dimmed ? 0.28 : 1};transition:opacity 160ms ease;">` +
    `<span style="display:block;width:10px;height:10px;border-radius:50%;background:${user.color};box-shadow:0 0 0 2px #fff;"></span>` +
    `<span style="padding:2px 6px;border-radius:10px;background:${user.color};color:#fff;font-size:11px;white-space:nowrap;">${nickname}</span>` +
    `</div>`
  );
}

/**
 * 다른 참여자의 뷰포트(Rectangle)와 커서(Marker + HTML 아이콘)를 지도 위에 그린다.
 * 자기 자신은 presence 스토어에 애초에 담기지 않으므로 별도 필터링이 필요 없다.
 */
export function PresenceLayer({map, store, dimmed = false}: PresenceLayerProps) {
  const participants = useStore(store, state => state.participants);
  const viewports = useStore(store, state => state.viewports);
  const cursors = useStore(store, state => state.cursors);

  const rectanglesRef = useRef(new Map<string, naver.maps.Rectangle>());
  const markersRef = useRef(new Map<string, naver.maps.Marker>());

  useEffect(() => {
    if (!map) return;
    const rectangles = rectanglesRef.current;

    for (const [userId, rectangle] of rectangles) {
      if (!(userId in participants)) {
        rectangle.setMap(null);
        rectangles.delete(userId);
      }
    }

    for (const [userId, viewport] of Object.entries(viewports)) {
      const user = participants[userId];
      if (!user) continue;
      const bounds = new naver.maps.LatLngBounds(
        new naver.maps.LatLng(viewport.bounds.minLat, viewport.bounds.minLng),
        new naver.maps.LatLng(viewport.bounds.maxLat, viewport.bounds.maxLng),
      );
      const existing = rectangles.get(userId);
      if (existing) {
        existing.setBounds(bounds);
        existing.setOptions('strokeOpacity', dimmed ? 0.28 : 1);
      } else {
        rectangles.set(
          userId,
          new naver.maps.Rectangle({
            map,
            bounds,
            strokeColor: user.color,
            strokeWeight: 2,
            strokeOpacity: dimmed ? 0.28 : 1,
            fillOpacity: 0,
            clickable: false,
          }),
        );
      }
    }
  }, [map, participants, viewports, dimmed]);

  useEffect(() => {
    if (!map) return;
    const markers = markersRef.current;

    for (const [userId, marker] of markers) {
      if (!(userId in participants)) {
        marker.setMap(null);
        markers.delete(userId);
      }
    }

    for (const [userId, pos] of Object.entries(cursors)) {
      const user = participants[userId];
      if (!user) continue;
      const position = new naver.maps.LatLng(pos.lat, pos.lng);
      const existing = markers.get(userId);
      if (existing) {
        existing.setPosition(position);
        existing.setIcon({
          content: cursorIconHtml(user, dimmed),
          anchor: new naver.maps.Point(4, 4),
        });
      } else {
        markers.set(
          userId,
          new naver.maps.Marker({
            map,
            position,
            icon: {content: cursorIconHtml(user, dimmed), anchor: new naver.maps.Point(4, 4)},
            clickable: false,
            zIndex: MAP_LAYERS.presence,
          }),
        );
      }
    }
  }, [map, participants, cursors, dimmed]);

  // 언마운트 시 지도에 남은 오버레이를 모두 제거한다.
  useEffect(() => {
    const rectangles = rectanglesRef.current;
    const markers = markersRef.current;
    return () => {
      for (const rectangle of rectangles.values()) rectangle.setMap(null);
      rectangles.clear();
      for (const marker of markers.values()) marker.setMap(null);
      markers.clear();
    };
  }, []);

  return null;
}
