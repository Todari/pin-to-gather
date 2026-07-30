'use client';

import {useEffect} from 'react';
import type {Place, SearchActivity, User} from '@pin-to-gather/protocol';
import {Button, Input, Text} from '@pin-to-gather/ui';
import {useSearch} from '@/hooks/useSearch';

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
}

function resolveNickname(userId: string, self: User | null, participants: Record<string, User>): string {
  if (self && userId === self.id) return `${self.nickname}(나)`;
  return participants[userId]?.nickname ?? '알 수 없는 참여자';
}

function resultMarkerIconHtml(): string {
  return (
    '<div style="width:14px;height:14px;border-radius:50%;background:#ffffff;' +
    'border:3px solid #8f2bf3;box-shadow:0 0 0 2px rgba(143,43,243,0.25);"></div>'
  );
}

/** 검색 입력 · 결과 리스트(임시 마커 포함) · 실시간 검색 활동 피드를 보여주는 플로팅 패널. */
export function SearchPanel({boardUuid, map, self, participants, searchFeed, onSelectPlace}: SearchPanelProps) {
  const {query, setQuery, results, status, errorMessage, search} = useSearch(boardUuid);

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
          zIndex: 300,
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

  return (
    <div
      style={{
        position: 'fixed',
        top: 76,
        left: 16,
        zIndex: 10,
        width: 320,
        maxHeight: 'calc(100vh - 96px)',
        overflowY: 'auto',
        background: 'rgba(255,255,255,0.96)',
        borderRadius: 16,
        boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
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
        <div style={{display: 'flex', flexDirection: 'column', gap: 4}}>
          {results.map(place => (
            <button
              key={place.placeId}
              type="button"
              onClick={() => onSelectPlace(place)}
              style={{textAlign: 'left', padding: '8px 10px', borderRadius: 10, border: 'none', background: 'transparent', cursor: 'pointer'}}
            >
              <Text textSize="bodyBold">{place.name}</Text>
              <Text textSize="caption" textColor="darkGray">
                {place.category} · {place.address}
              </Text>
            </button>
          ))}
        </div>
      ) : null}

      {searchFeed.length > 0 ? (
        <div style={{borderTop: '1px solid #E7E6EB', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6}}>
          <Text textSize="caption" textColor="darkGray">
            실시간 검색 활동
          </Text>
          {searchFeed.map((activity, index) => (
            <Text key={`${activity.userId}-${activity.at}-${index}`} textSize="caption" textColor="darkGray">
              {resolveNickname(activity.userId, self, participants)}님이 &lsquo;{activity.query}&rsquo; 검색
            </Text>
          ))}
        </div>
      ) : null}
    </div>
  );
}
