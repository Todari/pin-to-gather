'use client';

import {useEffect, useRef, useState} from 'react';
import type {Place, SearchActivity, User} from '@pin-to-gather/protocol';
import {Button, Input, PIN_COLORS, Text} from '@pin-to-gather/ui';
import {useSearch} from '@/hooks/useSearch';
import {MAP_LAYERS, UI_LAYERS} from '@/lib/layers';

const {ink, canvas, cobalt, mint, butter, sky, white} = PIN_COLORS;
const RESULT_COLORS = [white, sky, butter, mint] as const;

export interface SearchPanelProps {
  boardUuid: string;
  /** NaverMap의 onReady에서 전달받은 지도 인스턴스. 준비 전에는 null(결과 마커를 그리지 않는다). */
  map: naver.maps.Map | null;
  self: User | null;
  /** 자신을 제외한 참여자. userId → User(presence 스토어). */
  participants: Record<string, User>;
  /** 최신순 검색 활동 피드(presence 스토어, 최근 10건). */
  searchFeed: SearchActivity[];
  /** 결과 항목 클릭 시 호출된다(지도 이동 + 상세 시트는 호출부 책임). */
  onSelectPlace: (place: Place) => void;
  /** 모바일에서 다른 플로팅 화면과 겹치지 않도록 상위에 열린 상태를 알린다. */
  onOpenChange?: (open: boolean) => void;
}

function resolveNickname(userId: string, self: User | null, participants: Record<string, User>): string {
  if (self && userId === self.id) return `${self.nickname}(나)`;
  return participants[userId]?.nickname ?? '알 수 없는 참여자';
}

function resultMarkerIconHtml(): string {
  return (
    `<div style="width:16px;height:16px;border-radius:50% 50% 50% 4px;background:${cobalt};` +
    `border:2px solid ${ink};box-shadow:3px 3px 0 ${ink};"></div>`
  );
}

/** 검색 입력 · 결과 리스트(임시 마커 포함) · 실시간 검색 활동 피드를 보여주는 플로팅 패널. */
export function SearchPanel({
  boardUuid,
  map,
  self,
  participants,
  searchFeed,
  onSelectPlace,
  onOpenChange,
}: SearchPanelProps) {
  const {query, setQuery, results, status, errorMessage, search} = useSearch(boardUuid);
  const [isOpen, setIsOpen] = useState(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    const saved = window.sessionStorage.getItem('ptg-search-panel-open');
    const initialOpen = saved === null ? window.matchMedia('(min-width: 721px)').matches : saved === 'true';
    setIsOpen(initialOpen);
    onOpenChangeRef.current?.(initialOpen);
  }, []);

  // 결과가 바뀔 때마다 임시 마커를 전부 그리고, 다음 실행(또는 언마운트) 전에 정리한다 —
  // 핀 마커(PinLayer)와 달리 검색 결과는 항상 통째로 교체되므로 diff가 필요 없다.
  useEffect(() => {
    if (!map) return;
    const markers = results.map(
      place =>
        new naver.maps.Marker({
          map,
          position: new naver.maps.LatLng(place.location.lat, place.location.lng),
          icon: {content: resultMarkerIconHtml(), anchor: new naver.maps.Point(7, 7)},
          zIndex: MAP_LAYERS.searchResult,
        }),
    );
    return () => {
      for (const marker of markers) marker.setMap(null);
    };
  }, [map, results]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void search(query);
  };

  const togglePanel = () => {
    setIsOpen(current => {
      const next = !current;
      window.sessionStorage.setItem('ptg-search-panel-open', String(next));
      onOpenChange?.(next);
      return next;
    });
  };

  return (
    <div
      className={`search-panel search-panel--${isOpen ? 'open' : 'closed'}`}
      style={{
        position: 'fixed',
        top: 92,
        left: 16,
        zIndex: UI_LAYERS.floatingControl,
        width: isOpen ? 'min(340px, calc(100vw - 32px))' : 'min(200px, calc(100vw - 32px))',
        maxHeight: 'calc(100vh - 112px)',
        overflowY: isOpen ? 'auto' : 'hidden',
        background: canvas,
        border: `2px solid ${ink}`,
        borderRadius: 8,
        boxShadow: `6px 6px 0 ${ink}`,
        padding: isOpen ? 16 : '10px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
      }}
    >
      <button
        type="button"
        data-testid="search-panel-toggle"
        aria-expanded={isOpen}
        aria-controls="place-search-panel-content"
        aria-label={isOpen ? '장소 찾기 패널 접기' : '장소 찾기 패널 펼치기'}
        onClick={togglePanel}
        style={{
          display: 'flex',
          width: '100%',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 9,
          color: ink,
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            padding: '6px 9px',
            border: `2px solid ${ink}`,
            borderRadius: 4,
            background: sky,
            boxShadow: `2px 2px 0 ${ink}`,
            fontSize: 11,
            fontWeight: 900,
            letterSpacing: '-0.02em',
          }}
        >
          <span aria-hidden style={{fontSize: 13}}>
            ⌕
          </span>
          장소 검색
        </span>
        <span aria-hidden style={{fontSize: 15, fontWeight: 950, lineHeight: 1}}>
          {isOpen ? '−' : '+'}
        </span>
      </button>

      {isOpen ? (
        <div id="place-search-panel-content" style={{display: 'flex', flexDirection: 'column', gap: 14}}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              color: '#625D6B',
              fontSize: 10,
              fontWeight: 800,
            }}
          >
            <span>맛집·카페·관광지를 찾아보세요</span>
            <span style={{display: 'inline-flex', alignItems: 'center', gap: 5, color: cobalt}}>
              <span
                aria-hidden
                style={{width: 8, height: 8, borderRadius: '50%', border: `2px solid ${ink}`, background: mint}}
              />
              실시간
            </span>
          </div>

          <form onSubmit={handleSubmit} style={{display: 'flex', gap: 8, alignItems: 'flex-end'}}>
            <div style={{flex: 1}}>
              <Input placeholder="장소를 검색해보세요" value={query} onChange={event => setQuery(event.target.value)} />
            </div>
            <Button type="submit" variants="primary" buttonSize="md" isLoading={status === 'loading'}>
              검색
            </Button>
          </form>

          {errorMessage ? (
            <Text textSize="caption" textColor="error">
              {errorMessage}
            </Text>
          ) : null}

          {results.length > 0 ? (
            <div style={{display: 'flex', flexDirection: 'column', gap: 9}}>
              {results.map((place, index) => (
                <button
                  key={place.placeId}
                  type="button"
                  data-testid="search-result"
                  onClick={() => onSelectPlace(place)}
                  style={{
                    textAlign: 'left',
                    padding: '11px 12px',
                    borderRadius: 11,
                    border: `2px solid ${ink}`,
                    background: RESULT_COLORS[index % RESULT_COLORS.length],
                    boxShadow: `2px 2px 0 ${ink}`,
                    cursor: 'pointer',
                    transition: 'transform 120ms ease, box-shadow 120ms ease',
                  }}
                >
                  <Text textSize="bodyBold">{place.name}</Text>
                  <Text textSize="caption" textColor="darkGray">
                    {place.category} · {place.address}
                  </Text>
                  {place.description ? (
                    <span
                      style={{
                        display: '-webkit-box',
                        overflow: 'hidden',
                        marginTop: 5,
                        color: '#4E4954',
                        fontSize: 10,
                        fontWeight: 700,
                        lineHeight: 1.45,
                        WebkitBoxOrient: 'vertical',
                        WebkitLineClamp: 2,
                      }}
                    >
                      {place.description}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}

          {searchFeed.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
                padding: 12,
                border: `2px solid ${ink}`,
                borderRadius: 4,
                background: butter,
              }}
            >
              <Text textSize="caption" textColor="black">
                친구들이 찾은 장소
              </Text>
              {searchFeed.map((activity, index) => (
                <Text key={`${activity.userId}-${activity.at}-${index}`} textSize="caption" textColor="black">
                  {resolveNickname(activity.userId, self, participants)}님이 &lsquo;{activity.query}&rsquo; 검색
                </Text>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
