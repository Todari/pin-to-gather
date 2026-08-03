'use client';

import {useEffect, useRef, useState} from 'react';
import {useParams} from 'next/navigation';
import Link from 'next/link';
import {PIN_COLORS, Box, Container, VStack, Text, Button} from '@pin-to-gather/ui';
import {useStore} from 'zustand/react';
import type {Pin, Place} from '@pin-to-gather/protocol';
import {ApiError} from '@/lib/api';
import {useBoard} from '@/hooks/useBoard';
import {useNaverMaps} from '@/hooks/useNaverMaps';
import {useBoardSocket} from '@/hooks/useBoardSocket';
import {usePins} from '@/hooks/usePins';
import {NaverMap} from '@/components/NaverMap';
import {PresenceLayer} from '@/components/PresenceLayer';
import {ParticipantsBar} from '@/components/ParticipantsBar';
import {ConnectionBadge} from '@/components/ConnectionBadge';
import {SearchPanel} from '@/components/SearchPanel';
import {PinLayer} from '@/components/PinLayer';
import {PinDetailSheet, type PinDetailSheetTarget} from '@/components/PinDetailSheet';
import {PlaceBoard} from '@/components/PlaceBoard';
import {TripPlanner} from '@/components/TripPlanner';
import {TripRouteLayer} from '@/components/TripRouteLayer';
import {BoardGuide} from '@/components/BoardGuide';
import {UI_LAYERS} from '@/lib/layers';
import {showErrorToast, showToast} from '@/lib/toast';
import {currentTripDate, enumerateTripDates, scheduledPinsForDate} from '@/lib/tripSchedule';

const {ink, canvas, cobalt, mint, butter, white} = PIN_COLORS;

export default function BoardPage() {
  const boardUuid = useParams().boardUuid as string;
  const boardState = useBoard(boardUuid);
  const {data: board, error, isPending} = boardState;
  const naverMaps = useNaverMaps();
  const [map, setMap] = useState<naver.maps.Map | null>(null);
  const [detailTarget, setDetailTarget] = useState<PinDetailSheetTarget | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [tripOpen, setTripOpen] = useState(false);
  const [activeTripDate, setActiveTripDate] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<'idle' | 'shared' | 'copied'>('idle');
  const [locationStatus, setLocationStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [movingPinId, setMovingPinId] = useState<number | null>(null);
  const locationCircleRef = useRef<naver.maps.Circle | null>(null);
  const pins = usePins(boardUuid);
  const {
    status: socketStatus,
    isConnected,
    self,
    store: presenceStore,
    sendViewport,
    sendCursor,
  } = useBoardSocket(boardUuid, {
    onWelcome: reconnected => {
      if (reconnected) {
        void pins.revalidate();
        void boardState.revalidate();
      }
    },
    onBoardUpdated: updatedBoard => {
      boardState.upsertBoard(updatedBoard);
      void pins.revalidate();
    },
    onPinUpserted: pin => pins.upsertPin(pin),
    onFavoriteChanged: event => pins.applyFavorite(event, self?.id ?? null),
  });
  // Record 참조 자체만 구독한다 — Object.values는 렌더 시점에 계산해 불필요한 리렌더(예: 남의 커서 이동마다)를 피한다.
  const participantsById = useStore(presenceStore, state => state.participants);
  const searchFeed = useStore(presenceStore, state => state.searchFeed);

  useEffect(() => {
    if (window.localStorage.getItem('ptg-board-guide-seen-v1') !== 'true') setShowGuide(true);
  }, []);

  useEffect(() => {
    if (!tripOpen) return;
    const dates = enumerateTripDates(board?.startDate, board?.endDate);
    const fallback = currentTripDate(board?.startDate, board?.endDate) ?? dates[0] ?? null;
    setActiveTripDate(current => (current && dates.includes(current) ? current : fallback));
  }, [board?.endDate, board?.startDate, tripOpen]);

  useEffect(
    () => () => {
      try {
        locationCircleRef.current?.setMap(null);
      } catch {
        // 지도 SDK가 먼저 정리된 경우에는 별도 작업이 필요 없다.
      }
    },
    [],
  );

  const handleSelectPlace = (place: Place) => {
    map?.panTo(new naver.maps.LatLng(place.location.lat, place.location.lng));
    setTripOpen(false);
    setDetailTarget({place});
  };

  const handleSelectPin = (pin: Pin) => {
    map?.panTo(new naver.maps.LatLng(pin.place.location.lat, pin.place.location.lng));
    setTripOpen(false);
    setDetailTarget({place: pin.place, initialPin: pin});
  };

  const closeGuide = () => {
    window.localStorage.setItem('ptg-board-guide-seen-v1', 'true');
    setShowGuide(false);
  };

  const toggleGuide = () => {
    if (showGuide) {
      closeGuide();
      return;
    }
    setShowGuide(true);
  };

  const handleShare = async () => {
    const url = window.location.href;
    const nativeShare = (navigator as unknown as {share?: (data: ShareData) => Promise<void>}).share;
    try {
      if (nativeShare) {
        await nativeShare.call(navigator, {
          title: `${board?.title ?? '공유 여행 지도'} | 핀투게더`,
          text: '같이 갈 장소를 핀투게더에서 모아봐요.',
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
      }
      setShareStatus(nativeShare ? 'shared' : 'copied');
      showToast(nativeShare ? '초대 링크를 공유했어요' : '초대 링크를 복사했어요');
      window.setTimeout(() => setShareStatus('idle'), 1800);
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === 'AbortError') return;
      showErrorToast(shareError, '초대 링크를 공유하지 못했습니다');
    }
  };

  const handleMoveToCurrentLocation = () => {
    if (!map) return;
    if (!navigator.geolocation) {
      showErrorToast(new Error('이 브라우저에서는 현재 위치를 사용할 수 없어요'));
      return;
    }
    setLocationStatus('loading');
    navigator.geolocation.getCurrentPosition(
      position => {
        const center = new naver.maps.LatLng(position.coords.latitude, position.coords.longitude);
        map.panTo(center);
        map.setZoom(Math.max(map.getZoom(), 16));
        if (locationCircleRef.current) {
          locationCircleRef.current.setCenter(center);
          locationCircleRef.current.setMap(map);
        } else {
          locationCircleRef.current = new naver.maps.Circle({
            map,
            center,
            radius: Math.max(position.coords.accuracy, 18),
            strokeColor: cobalt,
            strokeWeight: 3,
            fillColor: cobalt,
            fillOpacity: 0.22,
          });
        }
        setLocationStatus('ready');
        showToast('현재 위치로 지도를 옮겼어요');
      },
      () => {
        setLocationStatus('idle');
        showErrorToast(new Error('위치 권한을 허용하면 현재 위치를 볼 수 있어요'));
      },
      {enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000},
    );
  };

  const handleSwapPins = async (pin: Pin, other: Pin) => {
    const selected = scheduledPinsForDate(pins.pins, pin.scheduledDate ?? null);
    const currentIndex = selected.findIndex(item => item.id === pin.id);
    const currentOrder = pin.visitOrder && pin.visitOrder > 0 ? pin.visitOrder : currentIndex + 1;
    const otherIndex = selected.findIndex(item => item.id === other.id);
    const otherOrder = other.visitOrder && other.visitOrder > 0 ? other.visitOrder : otherIndex + 1;
    setMovingPinId(pin.id);
    try {
      await Promise.all([
        pins.setPlanning(pin.id, {visitOrder: otherOrder}),
        pins.setPlanning(other.id, {visitOrder: currentOrder}),
      ]);
    } catch (moveError) {
      await pins.revalidate();
      throw moveError;
    } finally {
      setMovingPinId(null);
    }
  };

  const handleMoveSelected = async (pin: Pin, direction: -1 | 1) => {
    const selected = scheduledPinsForDate(pins.pins, pin.scheduledDate ?? null);
    const currentIndex = selected.findIndex(item => item.id === pin.id);
    const other = selected[currentIndex + direction];
    if (currentIndex < 0 || !other) return;
    try {
      await handleSwapPins(pin, other);
      showToast('여행 순서를 바꿨어요');
    } catch (moveError) {
      showErrorToast(moveError, '여행 순서를 바꾸지 못했습니다');
    }
  };

  const toggleTripPlanner = () => {
    setTripOpen(value => {
      const next = !value;
      if (next) {
        const dates = enumerateTripDates(board?.startDate, board?.endDate);
        setActiveTripDate(currentTripDate(board?.startDate, board?.endDate) ?? dates[0] ?? null);
        setDetailTarget(null);
      }
      return next;
    });
  };

  if (isPending) {
    return (
      <Container center p="80px 16px">
        <Text textColor="darkGray">불러오는 중...</Text>
      </Container>
    );
  }

  if (error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <Container center p="80px 16px">
        <VStack gap={16} align="center">
          <Text textSize="title">{notFound ? '보드를 찾을 수 없어요' : '보드를 불러오지 못했어요'}</Text>
          <Text textColor="darkGray">{error.message}</Text>
          <Link href="/">
            <Button variants="secondary">홈으로 돌아가기</Button>
          </Link>
        </VStack>
      </Container>
    );
  }

  if (naverMaps.status === 'missing-key') {
    return (
      <Container center p="80px 16px">
        <VStack gap={16} align="center">
          <Text textSize="title">지도 키가 설정되지 않았습니다</Text>
          <Text textColor="darkGray">NEXT_PUBLIC_NCP_CLIENT_ID 환경 변수를 설정해주세요</Text>
        </VStack>
      </Container>
    );
  }

  if (naverMaps.status === 'error') {
    return (
      <Container center p="80px 16px">
        <VStack gap={16} align="center">
          <Text textSize="title">지도를 불러오지 못했습니다</Text>
          <Text textColor="darkGray">{naverMaps.errorMessage ?? '잠시 후 다시 시도해주세요'}</Text>
        </VStack>
      </Container>
    );
  }

  if (naverMaps.status === 'loading') {
    return (
      <Container center p="80px 16px">
        <Text textColor="darkGray">지도를 불러오는 중...</Text>
      </Container>
    );
  }

  return (
    <div
      className={[
        'board-shell',
        searchOpen ? 'board-shell--search-open' : '',
        boardOpen ? 'board-shell--board-open' : '',
        detailTarget ? 'board-shell--detail-open' : '',
        tripOpen ? 'board-shell--trip-open' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{position: 'relative', width: '100vw', height: '100vh', background: canvas}}
    >
      <Box
        className="board-toolbar"
        fixed
        w="auto"
        z={UI_LAYERS.toolbar}
        p="10px 14px"
        bg={canvas}
        style={{
          top: 12,
          left: 12,
          right: 12,
          display: 'flex',
          minHeight: 58,
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          border: `2px solid ${ink}`,
          borderRadius: 8,
          boxShadow: `5px 5px 0 ${ink}`,
        }}
      >
        <div style={{display: 'flex', minWidth: 0, alignItems: 'center', gap: 11}}>
          <Link
            href="/"
            aria-label="홈으로 이동"
            style={{
              display: 'grid',
              flex: '0 0 auto',
              width: 36,
              height: 36,
              placeItems: 'center',
              border: `2px solid ${ink}`,
              borderRadius: 3,
              background: cobalt,
              boxShadow: `2px 2px 0 ${ink}`,
              color: white,
              fontSize: 12,
              fontWeight: 900,
              textDecoration: 'none',
            }}
          >
            <span aria-hidden style={{width: 10, height: 10, border: `3px solid ${white}`, borderRadius: '50%'}} />
          </Link>
          <div style={{minWidth: 0}}>
            <div
              style={{
                marginBottom: 2,
                color: cobalt,
                fontFamily: 'var(--font-geist-mono)',
                fontSize: 9,
                fontWeight: 900,
                letterSpacing: '0.1em',
              }}
            >
              LIVE COORDINATE
            </div>
            <div
              title={board.title}
              style={{
                maxWidth: 'min(38vw, 360px)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 16,
                fontWeight: 900,
                letterSpacing: '-0.03em',
              }}
            >
              {board.title}
            </div>
          </div>
        </div>
        <div className="board-toolbar-actions" style={{display: 'flex', alignItems: 'center', gap: 12}}>
          <button
            type="button"
            className="board-trip-button"
            data-testid="trip-planner-toggle"
            aria-expanded={tripOpen}
            aria-label={
              tripOpen
                ? '여행 일정 닫기'
                : currentTripDate(board.startDate, board.endDate)
                  ? '오늘 일정 열기'
                  : '여행 일정 열기'
            }
            onClick={toggleTripPlanner}
            style={{
              display: 'inline-flex',
              height: 32,
              alignItems: 'center',
              gap: 6,
              padding: '0 9px',
              border: `2px solid ${ink}`,
              borderRadius: 16,
              background: tripOpen ? cobalt : mint,
              boxShadow: `2px 2px 0 ${ink}`,
              color: tripOpen ? white : ink,
              cursor: 'pointer',
              fontSize: 10,
              fontWeight: 900,
              whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden>{currentTripDate(board.startDate, board.endDate) ? '▶' : '▦'}</span>
            <span className="board-trip-label">
              {currentTripDate(board.startDate, board.endDate) ? '오늘 일정' : '일정'}
            </span>
          </button>
          <button
            type="button"
            className="board-share-button"
            data-testid="board-share"
            aria-label={
              shareStatus === 'shared'
                ? '친구 초대 링크 공유됨'
                : shareStatus === 'copied'
                  ? '친구 초대 링크 복사됨'
                  : '친구 초대 링크 공유'
            }
            onClick={() => void handleShare()}
            style={{
              display: 'inline-flex',
              height: 32,
              alignItems: 'center',
              gap: 6,
              padding: '0 9px',
              border: `2px solid ${ink}`,
              borderRadius: 16,
              background: white,
              boxShadow: `2px 2px 0 ${ink}`,
              color: ink,
              cursor: 'pointer',
              fontSize: 10,
              fontWeight: 900,
              whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden style={{fontSize: 13}}>
              {shareStatus === 'idle' ? '↗' : '✓'}
            </span>
            <span className="board-share-label">
              {shareStatus === 'shared' ? '공유됨' : shareStatus === 'copied' ? '복사됨' : '친구 초대'}
            </span>
          </button>
          <button
            type="button"
            className="board-help-button"
            data-testid="board-guide-toggle"
            aria-expanded={showGuide}
            onClick={toggleGuide}
            style={{
              display: 'inline-flex',
              height: 32,
              alignItems: 'center',
              gap: 6,
              padding: '0 9px',
              border: `2px solid ${ink}`,
              borderRadius: 16,
              background: butter,
              boxShadow: `2px 2px 0 ${ink}`,
              color: ink,
              cursor: 'pointer',
              fontSize: 10,
              fontWeight: 900,
              whiteSpace: 'nowrap',
            }}
          >
            <span aria-hidden style={{fontSize: 13}}>
              ?
            </span>
            <span className="board-help-label">사용법</span>
          </button>
          <div className="board-participants">
            {self ? <ParticipantsBar self={self} participants={Object.values(participantsById)} /> : null}
          </div>
          <ConnectionBadge status={socketStatus} />
        </div>
      </Box>
      <NaverMap onReady={setMap} onBoundsChanged={sendViewport} onMouseMove={sendCursor} />
      <PresenceLayer map={map} store={presenceStore} dimmed={socketStatus !== 'connected'} />
      {showGuide ? <BoardGuide onClose={closeGuide} /> : null}
      <PinLayer map={map} boardUuid={boardUuid} onSelectPin={handleSelectPin} />
      <TripRouteLayer map={map} pins={pins.pins} activeDate={tripOpen ? activeTripDate : null} />
      <PlaceBoard
        pins={pins.pins}
        onSelectPin={handleSelectPin}
        onMoveSelected={(pin, direction) => void handleMoveSelected(pin, direction)}
        movingPinId={movingPinId}
        onOpenChange={setBoardOpen}
      />
      {tripOpen ? (
        <TripPlanner
          board={board}
          pins={pins.pins}
          activeDate={activeTripDate}
          isConnected={isConnected}
          onActiveDateChange={setActiveTripDate}
          onUpdateSchedule={async schedule => {
            const updated = await boardState.updateSchedule(schedule);
            await pins.revalidate();
            const dates = enumerateTripDates(updated.startDate, updated.endDate);
            setActiveTripDate(currentTripDate(updated.startDate, updated.endDate) ?? dates[0] ?? null);
          }}
          onSetPlanning={pins.setPlanning}
          onSwapPins={handleSwapPins}
          onSelectPin={handleSelectPin}
          onClose={() => setTripOpen(false)}
        />
      ) : null}
      <SearchPanel
        boardUuid={boardUuid}
        map={map}
        self={self}
        participants={participantsById}
        searchFeed={searchFeed}
        onSelectPlace={handleSelectPlace}
        onOpenChange={setSearchOpen}
      />
      <button
        type="button"
        className="current-location-control"
        data-testid="current-location"
        aria-label={locationStatus === 'loading' ? '현재 위치를 찾는 중' : '현재 위치로 이동'}
        disabled={!map || locationStatus === 'loading'}
        onClick={handleMoveToCurrentLocation}
        style={{
          position: 'fixed',
          right: 16,
          bottom: 'calc(94px + env(safe-area-inset-bottom))',
          zIndex: UI_LAYERS.floatingControl,
          display: 'inline-flex',
          height: 42,
          alignItems: 'center',
          gap: 7,
          padding: '0 11px',
          border: `2px solid ${ink}`,
          borderRadius: 21,
          background: white,
          boxShadow: `3px 3px 0 ${ink}`,
          color: ink,
          cursor: locationStatus === 'loading' ? 'wait' : 'pointer',
          fontSize: 10,
          fontWeight: 900,
        }}
      >
        <span
          aria-hidden
          style={{
            width: 12,
            height: 12,
            border: `3px solid ${cobalt}`,
            borderRadius: '50%',
            boxShadow: `0 0 0 2px ${ink}`,
          }}
        />
        {locationStatus === 'loading' ? '찾는 중' : '현재 위치'}
      </button>
      {detailTarget ? (
        <PinDetailSheet
          key={detailTarget.place.placeId}
          boardUuid={boardUuid}
          target={detailTarget}
          isConnected={isConnected}
          selfId={self?.id ?? null}
          onClose={() => setDetailTarget(null)}
        />
      ) : null}
      <style>{`
        .board-shell--trip-open .place-board,
        .board-shell--trip-open .place-board-toggle {
          display: none !important;
        }

        @media (max-width: 520px) {
          .board-toolbar {
            top: 8px !important;
            left: 8px !important;
            right: 8px !important;
            padding: 8px 10px !important;
            flex-wrap: nowrap !important;
            gap: 6px !important;
          }

          .board-toolbar-actions {
            gap: 6px !important;
          }

          .board-participants {
            display: none;
          }

          .board-help-button {
            width: 32px !important;
            padding: 0 !important;
            justify-content: center !important;
          }

          .board-help-label {
            display: none;
          }

          .board-share-button {
            width: 32px !important;
            padding: 0 !important;
            justify-content: center !important;
          }

          .board-share-label {
            display: none;
          }

          .board-trip-button {
            width: 32px !important;
            padding: 0 !important;
            justify-content: center !important;
          }

          .board-trip-label {
            display: none;
          }

          .search-panel--open {
            top: 82px !important;
            left: 8px !important;
            width: calc(100vw - 16px) !important;
            max-height: calc(100vh - 120px) !important;
            padding: 14px !important;
          }

          .search-panel--closed {
            top: 82px !important;
            left: 8px !important;
            width: min(200px, calc(100vw - 16px)) !important;
            padding: 10px 12px !important;
          }

          .current-location-control {
            right: 8px !important;
            bottom: calc(92px + env(safe-area-inset-bottom)) !important;
          }

          .board-shell--search-open .place-board,
          .board-shell--search-open .place-board-toggle,
          .board-shell--search-open .pin-legend,
          .board-shell--search-open [data-testid='pin-legend-toggle'],
          .board-shell--search-open .pin-layer-filter,
          .board-shell--search-open .current-location-control,
          .board-shell--board-open .search-panel,
          .board-shell--board-open .pin-legend,
          .board-shell--board-open [data-testid='pin-legend-toggle'],
          .board-shell--board-open .pin-layer-filter,
          .board-shell--board-open .current-location-control,
          .board-shell--detail-open .search-panel,
          .board-shell--detail-open .place-board,
          .board-shell--detail-open .place-board-toggle,
          .board-shell--detail-open .pin-legend,
          .board-shell--detail-open [data-testid='pin-legend-toggle'],
          .board-shell--detail-open .pin-layer-filter,
          .board-shell--detail-open .current-location-control,
          .board-shell--trip-open .search-panel,
          .board-shell--trip-open .pin-legend,
          .board-shell--trip-open [data-testid='pin-legend-toggle'],
          .board-shell--trip-open .pin-layer-filter,
          .board-shell--trip-open .current-location-control {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}
