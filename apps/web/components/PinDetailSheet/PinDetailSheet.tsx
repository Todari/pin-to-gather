'use client';

import {useEffect, useState} from 'react';
import type {Pin, Place} from '@pin-to-gather/protocol';
import {Button, PIN_COLORS} from '@pin-to-gather/ui';
import {ApiError} from '@/lib/api';
import {buildNaverMapLink, buildNaverRouteLink} from '@/lib/naverMapLink';
import {showErrorToast} from '@/lib/toast';
import {usePins} from '@/hooks/usePins';
import {UI_LAYERS} from '@/lib/layers';
import {formatTripDate} from '@/lib/tripSchedule';
import {
  PIN_REACTIONS,
  PLACE_BUCKETS,
  PLANNING_CATEGORIES,
  countPinReactions,
  reactionLabel,
  type PinBucket,
  type PinReaction,
  type PlanningCategory,
} from '@/lib/placePlanning';

const {ink, canvas, cobalt, mint, orange, butter, sky, white} = PIN_COLORS;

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
  selfId: string | null;
  onClose: () => void;
}

/**
 * 장소 상세 시트. 열릴 때마다 방문을 기록한다(POST → trace 자동 생성/갱신 — 서버가 멤버십과
 * 무관하게 허용하므로 WS 연결 여부와 상관없이 항상 시도한다). 이후 [핀 꽂기/해제]와 즐겨찾기
 * 토글은 멤버 전용 뮤테이션이라 WS 미연결 시 버튼을 비활성화하고 안내 문구를 보여준다.
 */
export function PinDetailSheet({boardUuid, target, isConnected, selfId, onClose}: PinDetailSheetProps) {
  const {pins, visitPlace, setPinState, setPlanning, setEvaluation, clearEvaluation, setFavorite} = usePins(boardUuid);
  const [pinId, setPinId] = useState<number | null>(target.initialPin?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [draftReaction, setDraftReaction] = useState<PinReaction | null>(null);
  const [draftNote, setDraftNote] = useState('');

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
        if (!cancelled) {
          const message = err instanceof ApiError ? err.message : '핀 정보를 불러오지 못했습니다';
          setError(message);
          showErrorToast(err, message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [target.place.placeId, visitPlace]);

  const pin = (pinId != null ? pins.find(p => p.id === pinId) : undefined) ?? target.initialPin;
  const myEvaluation = pin?.evaluations.find(evaluation => evaluation.user.id === selfId);
  const disabled = !isConnected || !pin || isBusy;
  const planningDisabled = disabled || pin?.state !== 'pinned';
  const reactionCounts = countPinReactions(pin?.evaluations ?? []);
  const naverMapLink = buildNaverMapLink(target.place);
  const publicRouteLink = buildNaverRouteLink(target.place);
  const walkingRouteLink = buildNaverRouteLink(target.place, 'walk');

  useEffect(() => {
    setDraftReaction(myEvaluation?.reaction ?? null);
    setDraftNote(myEvaluation?.note ?? '');
  }, [myEvaluation?.reaction, myEvaluation?.note]);

  const handleTogglePinned = async () => {
    if (!pin) return;
    setIsBusy(true);
    setError(null);
    try {
      await setPinState(pin.id, pin.state === 'pinned' ? 'trace' : 'pinned');
    } catch (err) {
      const message = err instanceof ApiError ? err.message : '핀 상태를 변경하지 못했습니다';
      setError(message);
      showErrorToast(err, message);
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
      const message = err instanceof ApiError ? err.message : '즐겨찾기를 변경하지 못했습니다';
      setError(message);
      showErrorToast(err, message);
    } finally {
      setIsBusy(false);
    }
  };

  const handlePlanningChange = async (change: {bucket: PinBucket} | {category: PlanningCategory}) => {
    if (!pin || pin.state !== 'pinned') return;
    setIsBusy(true);
    setError(null);
    try {
      await setPlanning(pin.id, change);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : '장소 분류를 변경하지 못했습니다';
      setError(message);
      showErrorToast(err, message);
    } finally {
      setIsBusy(false);
    }
  };

  const handleReaction = async (reaction: PinReaction) => {
    if (!pin || pin.state !== 'pinned') return;
    setIsBusy(true);
    setError(null);
    try {
      if (myEvaluation?.reaction === reaction) {
        await clearEvaluation(pin.id);
        setDraftReaction(null);
        setDraftNote('');
      } else {
        await setEvaluation(pin.id, reaction, draftNote);
        setDraftReaction(reaction);
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : '장소 평가를 저장하지 못했습니다';
      setError(message);
      showErrorToast(err, message);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveNote = async () => {
    if (!pin || pin.state !== 'pinned') return;
    if (!draftReaction) {
      setError('먼저 이 장소에 대한 평가를 선택해주세요');
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      await setEvaluation(pin.id, draftReaction, draftNote);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : '평가 메모를 저장하지 못했습니다';
      setError(message);
      showErrorToast(err, message);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="pin-detail-sheet"
      style={{
        position: 'fixed',
        right: 16,
        top: 92,
        zIndex: UI_LAYERS.pinDetail,
        width: 'min(370px, calc(100vw - 32px))',
        maxHeight: 'calc(100vh - 112px)',
        overflowY: 'auto',
        background: canvas,
        border: `2px solid ${ink}`,
        borderRadius: 8,
        boxShadow: `7px 7px 0 ${ink}`,
        padding: 18,
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10}}>
        <span
          style={{
            padding: '6px 9px',
            border: `2px solid ${ink}`,
            borderRadius: 4,
            background: sky,
            boxShadow: `2px 2px 0 ${ink}`,
            fontFamily: 'var(--font-geist-mono)',
            fontSize: 9,
            fontWeight: 900,
            letterSpacing: '0.08em',
          }}
        >
          TRIP PLACE
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          style={{
            display: 'grid',
            width: 34,
            height: 34,
            placeItems: 'center',
            border: `2px solid ${ink}`,
            borderRadius: 3,
            background: orange,
            boxShadow: `2px 2px 0 ${ink}`,
            color: ink,
            cursor: 'pointer',
            fontSize: 20,
            fontWeight: 900,
            lineHeight: 1,
          }}
        >
          ×
        </button>
      </div>

      <div>
        <span
          style={{
            display: 'inline-flex',
            marginBottom: 8,
            padding: '4px 7px',
            border: `2px solid ${ink}`,
            borderRadius: 3,
            background: mint,
            fontSize: 9,
            fontWeight: 900,
          }}
        >
          {target.place.category || '장소'}
        </span>
        <h2
          style={{
            margin: '0 0 8px',
            fontSize: 'clamp(1.6rem, 5vw, 2.35rem)',
            lineHeight: 1.05,
            letterSpacing: '-0.055em',
            fontWeight: 950,
          }}
        >
          {target.place.name}
        </h2>
        <p style={{margin: 0, color: '#625D6B', fontSize: 12, lineHeight: 1.55, fontWeight: 700}}>
          {target.place.address}
        </p>
        {pin?.state === 'pinned' && pin.savedBy ? (
          <div
            data-testid="pin-saved-by"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              marginTop: 9,
              padding: '6px 9px',
              border: `2px solid ${ink}`,
              borderRadius: 14,
              background: white,
              fontSize: 10,
              fontWeight: 850,
            }}
          >
            <span
              aria-hidden
              style={{
                width: 14,
                height: 14,
                border: `2px solid ${ink}`,
                borderRadius: '50%',
                background: pin.savedBy.color,
              }}
            />
            <span>
              저장한 사람 · <strong>{pin.savedBy.nickname}</strong>
              {pin.savedBy.id === selfId ? ' (나)' : ''}
            </span>
          </div>
        ) : null}
        {target.place.description ? (
          <p style={{margin: '8px 0 0', fontSize: 11, lineHeight: 1.55, fontWeight: 700}}>{target.place.description}</p>
        ) : null}
      </div>

      <a
        href={naverMapLink}
        target="_blank"
        rel="noreferrer"
        aria-label={`${target.place.name} 네이버 지도에서 사진·리뷰 보기`}
        style={{
          display: 'grid',
          gridTemplateColumns: '38px minmax(0, 1fr) auto',
          alignItems: 'center',
          gap: 10,
          padding: '11px 12px',
          border: `2px solid ${ink}`,
          borderRadius: 5,
          background: white,
          boxShadow: `4px 4px 0 ${ink}`,
          color: ink,
          textDecoration: 'none',
        }}
      >
        <span
          aria-hidden
          style={{
            display: 'grid',
            width: 36,
            height: 36,
            placeItems: 'center',
            border: `2px solid ${ink}`,
            borderRadius: 3,
            background: '#03C75A',
            color: white,
            fontFamily: 'var(--font-geist-mono)',
            fontSize: 16,
            fontWeight: 950,
          }}
        >
          N
        </span>
        <span style={{minWidth: 0}}>
          <span
            style={{
              display: 'block',
              marginBottom: 3,
              color: '#625D6B',
              fontSize: 8,
              fontWeight: 900,
              letterSpacing: '0.05em',
            }}
          >
            NAVER MAP
          </span>
          <strong style={{display: 'block', fontSize: 11, lineHeight: 1.3, fontWeight: 950}}>
            사진 · 메뉴 · 영업시간 · 리뷰 보기
          </strong>
        </span>
        <strong aria-hidden style={{fontSize: 18}}>
          ↗
        </strong>
      </a>

      <section
        aria-label="현재 위치에서 길찾기"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 7,
        }}
      >
        {[
          {label: '대중교통 길찾기', href: publicRouteLink, color: butter},
          {label: '도보 길찾기', href: walkingRouteLink, color: sky},
        ].map(route => (
          <a
            key={route.label}
            href={route.href}
            data-testid="naver-route-link"
            aria-label={`${target.place.name} 현재 위치에서 ${route.label}`}
            style={{
              display: 'flex',
              minHeight: 42,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '8px 7px',
              border: `2px solid ${ink}`,
              borderRadius: 4,
              background: route.color,
              boxShadow: `2px 2px 0 ${ink}`,
              color: ink,
              fontSize: 10,
              fontWeight: 950,
              textAlign: 'center',
              textDecoration: 'none',
            }}
          >
            <span aria-hidden>↗</span>
            {route.label}
          </a>
        ))}
      </section>

      {pin?.state === 'pinned' && pin.bucket === 'selected' ? (
        <section
          data-testid="pin-trip-schedule-status"
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto minmax(0, 1fr)',
            alignItems: 'center',
            gap: 9,
            padding: 10,
            border: `2px solid ${ink}`,
            borderRadius: 5,
            background: pin.completedAt ? mint : butter,
          }}
        >
          <span
            aria-hidden
            style={{
              display: 'grid',
              width: 30,
              height: 30,
              placeItems: 'center',
              border: `2px solid ${ink}`,
              borderRadius: '50%',
              background: white,
              fontSize: 11,
              fontWeight: 950,
            }}
          >
            {pin.completedAt ? '✓' : pin.visitOrder || '–'}
          </span>
          <span>
            <strong style={{display: 'block', marginBottom: 2, fontSize: 11, fontWeight: 950}}>
              {pin.scheduledDate ? formatTripDate(pin.scheduledDate) : '아직 날짜를 정하지 않았어요'}
            </strong>
            <span style={{display: 'block', color: '#625D6B', fontSize: 9, fontWeight: 750}}>
              {pin.completedAt ? '방문 완료 · ' : ''}
              상단 ‘일정’에서 날짜와 순서를 바꿀 수 있어요.
            </span>
          </span>
        </section>
      ) : null}

      {pin?.state === 'pinned' ? (
        <>
          <section
            aria-labelledby="place-group-heading"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
              padding: 12,
              border: `2px solid ${ink}`,
              borderRadius: 5,
              background: white,
            }}
          >
            <div>
              <strong id="place-group-heading" style={{display: 'block', marginBottom: 3, fontSize: 12}}>
                이 장소는 어디에 둘까요?
              </strong>
              <span style={{display: 'block', color: '#625D6B', fontSize: 9, fontWeight: 700}}>
                한 곳만 고르지 않고 여러 장소를 함께 분류해요.
              </span>
            </div>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
              {PLACE_BUCKETS.map(option => {
                const active = pin.bucket === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    disabled={planningDisabled}
                    onClick={() => void handlePlanningChange({bucket: option.value})}
                    style={{
                      padding: '7px 9px',
                      border: `2px solid ${ink}`,
                      borderRadius: 4,
                      background: active ? cobalt : canvas,
                      boxShadow: active ? `2px 2px 0 ${ink}` : 'none',
                      color: active ? white : ink,
                      cursor: planningDisabled ? 'not-allowed' : 'pointer',
                      fontSize: 10,
                      fontWeight: 900,
                      opacity: planningDisabled ? 0.55 : 1,
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section
            aria-labelledby="place-category-heading"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 9,
              padding: 12,
              border: `2px solid ${ink}`,
              borderRadius: 5,
              background: sky,
            }}
          >
            <strong id="place-category-heading" style={{fontSize: 12}}>
              방문 카테고리
            </strong>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6}}>
              {PLANNING_CATEGORIES.map(option => {
                const active = pin.planningCategory === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    disabled={planningDisabled}
                    onClick={() => void handlePlanningChange({category: option.value})}
                    style={{
                      minHeight: 36,
                      padding: '6px',
                      border: `2px solid ${ink}`,
                      borderRadius: 4,
                      background: active ? orange : white,
                      boxShadow: active ? `2px 2px 0 ${ink}` : 'none',
                      color: ink,
                      cursor: planningDisabled ? 'not-allowed' : 'pointer',
                      fontSize: 10,
                      fontWeight: 900,
                      opacity: planningDisabled ? 0.55 : 1,
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </section>

          <section
            aria-labelledby="place-evaluation-heading"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: 12,
              border: `2px solid ${ink}`,
              borderRadius: 5,
              background: butter,
            }}
          >
            <div>
              <strong id="place-evaluation-heading" style={{display: 'block', marginBottom: 3, fontSize: 12}}>
                내 의견 남기기
              </strong>
              <span style={{display: 'block', color: '#625D6B', fontSize: 9, fontWeight: 700}}>
                같은 평가를 한 번 더 누르면 내 의견이 지워져요.
              </span>
            </div>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6}}>
              {PIN_REACTIONS.map(option => {
                const active = draftReaction === option.value;
                const background = option.value === 'want' ? mint : option.value === 'okay' ? sky : '#FFD9E6';
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    disabled={planningDisabled}
                    onClick={() => void handleReaction(option.value)}
                    style={{
                      minHeight: 52,
                      padding: '7px 5px',
                      border: `2px solid ${ink}`,
                      borderRadius: 4,
                      background: active ? background : white,
                      boxShadow: active ? `2px 2px 0 ${ink}` : 'none',
                      color: ink,
                      cursor: planningDisabled ? 'not-allowed' : 'pointer',
                      fontSize: 9,
                      fontWeight: 900,
                      lineHeight: 1.25,
                      opacity: planningDisabled ? 0.55 : 1,
                    }}
                  >
                    {option.label}
                    <span
                      style={{
                        display: 'block',
                        marginTop: 3,
                        fontFamily: 'var(--font-geist-mono)',
                        fontSize: 8,
                      }}
                    >
                      {reactionCounts[option.value]}명
                    </span>
                  </button>
                );
              })}
            </div>
            <label style={{display: 'flex', flexDirection: 'column', gap: 5}}>
              <span style={{display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 9, fontWeight: 900}}>
                한 줄 메모
                <span style={{fontFamily: 'var(--font-geist-mono)'}}>{draftNote.length}/200</span>
              </span>
              <textarea
                aria-label="평가 메모"
                value={draftNote}
                maxLength={200}
                disabled={planningDisabled}
                placeholder="거리, 가격, 시간처럼 판단에 필요한 내용을 남겨보세요."
                onChange={event => setDraftNote(event.target.value)}
                style={{
                  minHeight: 66,
                  resize: 'vertical',
                  padding: '9px 10px',
                  border: `2px solid ${ink}`,
                  borderRadius: 4,
                  background: white,
                  color: ink,
                  font: 'inherit',
                  fontSize: 10,
                  fontWeight: 700,
                  lineHeight: 1.45,
                  outline: 'none',
                }}
              />
            </label>
            <Button
              type="button"
              variants="secondary"
              buttonSize="sm"
              display="full"
              disabled={planningDisabled || !draftReaction}
              onClick={() => void handleSaveNote()}
            >
              평가 메모 저장
            </Button>
          </section>

          {pin.evaluations.length > 0 ? (
            <section
              aria-labelledby="shared-opinions-heading"
              style={{display: 'flex', flexDirection: 'column', gap: 7}}
            >
              <strong id="shared-opinions-heading" style={{fontSize: 12}}>
                함께 본 의견 · {pin.evaluations.length}
              </strong>
              {pin.evaluations.map(evaluation => (
                <div
                  key={evaluation.user.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '26px minmax(0, 1fr)',
                    gap: 9,
                    padding: '9px 10px',
                    border: `2px solid ${ink}`,
                    borderRadius: 4,
                    background: white,
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      display: 'grid',
                      width: 24,
                      height: 24,
                      placeItems: 'center',
                      border: `2px solid ${ink}`,
                      borderRadius: '50%',
                      background: evaluation.user.color,
                      fontSize: 9,
                      fontWeight: 950,
                    }}
                  >
                    {evaluation.user.nickname.slice(0, 1)}
                  </span>
                  <span style={{minWidth: 0}}>
                    <span
                      style={{display: 'block', marginBottom: evaluation.note ? 3 : 0, fontSize: 9, fontWeight: 900}}
                    >
                      {evaluation.user.nickname} · {reactionLabel(evaluation.reaction)}
                    </span>
                    {evaluation.note ? (
                      <span
                        style={{display: 'block', color: '#625D6B', fontSize: 10, lineHeight: 1.4, fontWeight: 700}}
                      >
                        {evaluation.note}
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </section>
          ) : null}
        </>
      ) : (
        <p
          style={{
            margin: 0,
            padding: '11px 12px',
            border: `2px dashed ${ink}`,
            borderRadius: 4,
            background: white,
            fontSize: 10,
            lineHeight: 1.5,
            fontWeight: 800,
          }}
        >
          여행 후보에 추가하면 여러 장소를 분류하고 친구들과 함께 평가할 수 있어요.
        </p>
      )}

      {!isConnected ? (
        <p
          style={{
            margin: 0,
            padding: '10px 11px',
            border: `2px solid ${ink}`,
            borderRadius: 4,
            background: butter,
            fontSize: 11,
            lineHeight: 1.45,
            fontWeight: 800,
          }}
        >
          실시간 연결 후 장소 분류와 평가를 바꿀 수 있어요.
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: '10px 11px',
            border: `2px solid ${ink}`,
            borderRadius: 4,
            background: '#FFE1EC',
            color: '#8A003E',
            fontSize: 11,
            fontWeight: 800,
          }}
        >
          {error}
        </p>
      ) : null}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
          gap: 10,
        }}
      >
        <Button
          type="button"
          variants={pin?.state === 'pinned' ? 'secondary' : 'primary'}
          buttonSize="md"
          display="full"
          disabled={disabled}
          onClick={() => void handleTogglePinned()}
        >
          {pin?.state === 'pinned' ? '여행 후보에서 빼기' : '여행 후보에 추가'}
        </Button>
        <Button
          type="button"
          variants="ghost"
          buttonSize="md"
          display="full"
          disabled={disabled}
          onClick={() => void handleToggleFavorite()}
        >
          {pin?.favoritedByMe ? '⭐ 개인 별표 해제' : '☆ 개인 별표'}
          {pin ? ` (${pin.favoriteCount})` : ''}
        </Button>
      </div>
      <style>{`
        @media (max-width: 720px) {
          .pin-detail-sheet {
            top: auto !important;
            right: 8px !important;
            bottom: calc(36px + env(safe-area-inset-bottom)) !important;
            left: 8px !important;
            width: auto !important;
            max-height: min(60vh, 540px) !important;
            padding: 16px !important;
          }
        }
      `}</style>
    </div>
  );
}
