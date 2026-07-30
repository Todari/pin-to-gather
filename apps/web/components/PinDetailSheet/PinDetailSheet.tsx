'use client';

import {useEffect, useState} from 'react';
import type {Pin, Place} from '@pin-to-gather/protocol';
import {Button, Text} from '@pin-to-gather/ui';
import {ApiError} from '@/lib/api';
import {usePins} from '@/hooks/usePins';

export interface PinDetailSheetTarget {
  place: Place;
  /** PinLayer 마커 클릭처럼 이미 알고 있는 핀이 있으면 POST 완료 전까지 초기 렌더에 쓴다. */
  initialPin?: Pin;
}

export interface PinDetailSheetProps {
  boardUuid: string;
  target: PinDetailSheetTarget;
  /** WS 연결 여부 — [핀 꽂기/해제]·즐겨찾기는 멤버십(=WS 연결 이력)이 있어야 성공한다. */
  isConnected: boolean;
  onClose: () => void;
}

/**
 * 장소 상세 시트. 열릴 때마다 방문을 기록한다(POST → trace 자동 생성/갱신 — 서버가 멤버십과
 * 무관하게 허용하므로 WS 연결 여부와 상관없이 항상 시도한다). 이후 [핀 꽂기/해제]와 즐겨찾기
 * 토글은 멤버 전용 뮤테이션이라 WS 미연결 시 버튼을 비활성화하고 안내 문구를 보여준다.
 */
export function PinDetailSheet({boardUuid, target, isConnected, onClose}: PinDetailSheetProps) {
  const {pins, visitPlace, setPinState, setFavorite} = usePins(boardUuid);
  const [pinId, setPinId] = useState<number | null>(target.initialPin?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // 호출부가 target.place.placeId를 key로 써서 대상이 바뀌면 새 인스턴스로 마운트한다 —
  // 그래서 이 effect는 "같은 시트에서 대상이 바뀌는" 경우를 다룰 필요가 없다(pinId 초기값은
  // useState 초기화가 이미 담당).
  useEffect(() => {
    setError(null);

    let cancelled = false;
    visitPlace(target.place.placeId)
      .then(pin => {
        if (!cancelled) setPinId(pin.id);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : '핀 정보를 불러오지 못했습니다');
      });
    return () => {
      cancelled = true;
    };
  }, [target.place.placeId, visitPlace]);

  const pin = (pinId != null ? pins.find(p => p.id === pinId) : undefined) ?? target.initialPin;
  const disabled = !isConnected || !pin || isBusy;

  const handleTogglePinned = async () => {
    if (!pin) return;
    setIsBusy(true);
    setError(null);
    try {
      await setPinState(pin.id, pin.state === 'pinned' ? 'trace' : 'pinned');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '핀 상태를 변경하지 못했습니다');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleFavorite = async () => {
    if (!pin) return;
    setIsBusy(true);
    setError(null);
    try {
      await setFavorite(pin.id, !pin.favoritedByMe);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '즐겨찾기를 변경하지 못했습니다');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        right: 16,
        top: 76,
        zIndex: 20,
        width: 320,
        background: '#ffffff',
        borderRadius: 16,
        boxShadow: '0 4px 16px rgba(0,0,0,0.16)',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8}}>
        <div>
          <Text textSize="bodyBold">{target.place.name}</Text>
          <Text textSize="caption" textColor="darkGray">
            {target.place.category} · {target.place.address}
          </Text>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          style={{border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, lineHeight: 1}}
        >
          ×
        </button>
      </div>

      {!isConnected ? (
        <Text textSize="caption" textColor="darkGray">
          실시간 연결 후 이용할 수 있어요
        </Text>
      ) : null}
      {error ? (
        <Text textSize="caption" textColor="error">
          {error}
        </Text>
      ) : null}

      <div style={{display: 'flex', gap: 8}}>
        <Button
          type="button"
          variants={pin?.state === 'pinned' ? 'secondary' : 'primary'}
          buttonSize="md"
          disabled={disabled}
          onClick={() => void handleTogglePinned()}
        >
          {pin?.state === 'pinned' ? '핀 해제' : '핀 꽂기'}
        </Button>
        <Button type="button" variants="ghost" buttonSize="md" disabled={disabled} onClick={() => void handleToggleFavorite()}>
          {pin?.favoritedByMe ? '⭐ 즐겨찾기 해제' : '☆ 즐겨찾기'}
          {pin ? ` (${pin.favoriteCount})` : ''}
        </Button>
      </div>
    </div>
  );
}
