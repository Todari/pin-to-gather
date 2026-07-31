'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import type {Pin} from '@pin-to-gather/protocol';
import {PIN_COLORS} from '@pin-to-gather/ui';
import {
  PLACE_BUCKET_COLORS,
  PLACE_BUCKETS,
  countPinReactions,
  groupPlannedPins,
  planningCategoryLabel,
} from '@/lib/placePlanning';
import {UI_LAYERS} from '@/lib/layers';
import {formatTripDate} from '@/lib/tripSchedule';

const {ink, canvas, cobalt, mint, orange, butter, white} = PIN_COLORS;

export interface PlaceBoardProps {
  pins: Pin[];
  onSelectPin: (pin: Pin) => void;
  onMoveSelected?: (pin: Pin, direction: -1 | 1) => void;
  movingPinId?: number | null;
  /** 모바일에서 검색·상세 화면과 겹치지 않도록 상위에 열린 상태를 알린다. */
  onOpenChange?: (open: boolean) => void;
}

function scorePin(pin: Pin): number {
  const counts = countPinReactions(pin.evaluations);
  return counts.want * 2 + counts.okay - counts.pass;
}

export function PlaceBoard({pins, onSelectPin, onMoveSelected, movingPinId, onOpenChange}: PlaceBoardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const grouped = useMemo(() => groupPlannedPins(pins), [pins]);
  const plannedCount = pins.filter(pin => pin.state === 'pinned').length;

  useEffect(() => {
    const initialOpen = window.matchMedia('(min-width: 721px)').matches;
    setIsOpen(initialOpen);
    onOpenChangeRef.current?.(initialOpen);
  }, []);

  return (
    <>
      {isOpen ? (
        <aside
          className="place-board"
          data-testid="place-board"
          aria-label="장소 후보 보드"
          style={{
            position: 'fixed',
            top: 92,
            right: 16,
            bottom: 'calc(90px + env(safe-area-inset-bottom))',
            zIndex: UI_LAYERS.placeBoard,
            display: 'flex',
            width: 'min(370px, calc(100vw - 32px))',
            flexDirection: 'column',
            overflow: 'hidden',
            border: `2px solid ${ink}`,
            borderRadius: 8,
            background: canvas,
            boxShadow: `7px 7px 0 ${ink}`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '14px 15px',
              borderBottom: `2px solid ${ink}`,
              background: cobalt,
              color: white,
            }}
          >
            <div>
              <span
                style={{
                  display: 'block',
                  marginBottom: 3,
                  fontFamily: 'var(--font-geist-mono)',
                  fontSize: 8,
                  fontWeight: 900,
                  letterSpacing: '0.1em',
                }}
              >
                PLACE BOARD
              </span>
              <strong style={{fontSize: 17, fontWeight: 950, letterSpacing: '-0.04em'}}>
                함께 갈 장소 · {plannedCount}
              </strong>
            </div>
            <button
              type="button"
              aria-label="장소 보드 닫기"
              onClick={() => {
                setIsOpen(false);
                onOpenChange?.(false);
              }}
              style={{
                display: 'grid',
                width: 32,
                height: 32,
                flex: '0 0 auto',
                placeItems: 'center',
                border: `2px solid ${ink}`,
                borderRadius: 3,
                background: orange,
                boxShadow: `2px 2px 0 ${ink}`,
                color: ink,
                cursor: 'pointer',
                fontSize: 19,
                fontWeight: 950,
              }}
            >
              ×
            </button>
          </div>

          <div style={{display: 'flex', flex: 1, flexDirection: 'column', gap: 13, overflowY: 'auto', padding: 13}}>
            {plannedCount === 0 ? (
              <div
                style={{
                  padding: '18px 16px',
                  border: `2px dashed ${ink}`,
                  borderRadius: 5,
                  background: white,
                  textAlign: 'center',
                }}
              >
                <strong style={{display: 'block', marginBottom: 6, fontSize: 14}}>아직 담긴 장소가 없어요</strong>
                <span style={{display: 'block', color: '#625D6B', fontSize: 11, lineHeight: 1.55, fontWeight: 700}}>
                  장소를 검색하고 상세 화면에서
                  <br />
                  ‘여행 후보에 추가’를 눌러보세요.
                </span>
              </div>
            ) : null}

            {PLACE_BUCKETS.map(bucket => {
              const bucketPins =
                bucket.value === 'selected'
                  ? grouped.selected
                  : grouped[bucket.value].slice().sort((a, b) => scorePin(b) - scorePin(a));
              return (
                <section key={bucket.value} data-testid={`place-group-${bucket.value}`}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      marginBottom: 7,
                    }}
                  >
                    <div style={{display: 'flex', minWidth: 0, alignItems: 'center', gap: 7}}>
                      <span
                        aria-hidden
                        style={{
                          width: 12,
                          height: 12,
                          flex: '0 0 auto',
                          border: `2px solid ${ink}`,
                          borderRadius: 2,
                          background: PLACE_BUCKET_COLORS[bucket.value],
                        }}
                      />
                      <strong style={{fontSize: 12, fontWeight: 950}}>{bucket.label}</strong>
                    </div>
                    <span
                      style={{
                        minWidth: 24,
                        padding: '2px 6px',
                        border: `2px solid ${ink}`,
                        borderRadius: 10,
                        background: white,
                        fontFamily: 'var(--font-geist-mono)',
                        fontSize: 9,
                        fontWeight: 900,
                        textAlign: 'center',
                      }}
                    >
                      {bucketPins.length}
                    </span>
                  </div>
                  {bucketPins.length === 0 ? (
                    <div
                      style={{
                        padding: '8px 10px',
                        border: `1px dashed #A29CAA`,
                        borderRadius: 4,
                        color: '#7A7480',
                        fontSize: 9,
                        fontWeight: 700,
                      }}
                    >
                      {bucket.description}
                    </div>
                  ) : (
                    <div style={{display: 'flex', flexDirection: 'column', gap: 6}}>
                      {bucketPins.map(pin => {
                        const counts = countPinReactions(pin.evaluations);
                        const sameDayPins =
                          bucket.value === 'selected'
                            ? bucketPins.filter(item => item.scheduledDate === pin.scheduledDate)
                            : [];
                        const sameDayIndex = sameDayPins.findIndex(item => item.id === pin.id);
                        return (
                          <div
                            key={pin.id}
                            data-testid="place-board-card"
                            data-pin-id={pin.id}
                            style={{
                              width: '100%',
                              border: `2px solid ${ink}`,
                              borderRadius: 4,
                              background: white,
                              boxShadow: `2px 2px 0 ${ink}`,
                              color: ink,
                              overflow: 'hidden',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectPin(pin)}
                              style={{
                                display: 'grid',
                                gridTemplateColumns:
                                  bucket.value === 'selected' ? '28px minmax(0, 1fr) auto' : 'minmax(0, 1fr) auto',
                                gap: 9,
                                width: '100%',
                                padding: '10px 11px',
                                color: ink,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              {bucket.value === 'selected' ? (
                                <span
                                  data-testid="visit-order"
                                  aria-label={`방문 순서 ${pin.visitOrder || sameDayIndex + 1}`}
                                  style={{
                                    display: 'grid',
                                    width: 25,
                                    height: 25,
                                    placeItems: 'center',
                                    border: `2px solid ${ink}`,
                                    borderRadius: '50%',
                                    background: orange,
                                    fontFamily: 'var(--font-geist-mono)',
                                    fontSize: 10,
                                    fontWeight: 950,
                                  }}
                                >
                                  {pin.visitOrder || sameDayIndex + 1}
                                </span>
                              ) : null}
                              <span style={{minWidth: 0}}>
                                <strong
                                  style={{
                                    display: 'block',
                                    overflow: 'hidden',
                                    marginBottom: 4,
                                    fontSize: 12,
                                    fontWeight: 900,
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {pin.place.name}
                                </strong>
                                <span
                                  style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    gap: 5,
                                    color: '#625D6B',
                                    fontSize: 9,
                                    fontWeight: 750,
                                  }}
                                >
                                  <span>{planningCategoryLabel(pin.planningCategory)}</span>
                                  {bucket.value === 'selected' ? (
                                    <>
                                      <span aria-hidden>·</span>
                                      <span data-testid="place-card-scheduled-date">
                                        {pin.scheduledDate ? formatTripDate(pin.scheduledDate) : '날짜 미정'}
                                      </span>
                                    </>
                                  ) : null}
                                  {pin.savedBy ? (
                                    <>
                                      <span aria-hidden>·</span>
                                      <span
                                        data-testid="place-card-saved-by"
                                        style={{display: 'inline-flex', alignItems: 'center', gap: 4}}
                                      >
                                        <span
                                          aria-hidden
                                          style={{
                                            width: 9,
                                            height: 9,
                                            border: `1px solid ${ink}`,
                                            borderRadius: '50%',
                                            background: pin.savedBy.color,
                                          }}
                                        />
                                        {pin.savedBy.nickname} 저장
                                      </span>
                                    </>
                                  ) : null}
                                </span>
                              </span>
                              <span
                                aria-label={`가고 싶어요 ${counts.want}, 괜찮아요 ${counts.okay}, 이번엔 어려워요 ${counts.pass}`}
                                style={{
                                  alignSelf: 'center',
                                  fontFamily: 'var(--font-geist-mono)',
                                  fontSize: 9,
                                  fontWeight: 900,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                ♥{counts.want} · ○{counts.okay} · ×{counts.pass}
                              </span>
                            </button>
                            {bucket.value === 'selected' && sameDayPins.length > 1 ? (
                              <div
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                                  borderTop: `1px solid ${ink}`,
                                }}
                              >
                                {[
                                  {label: '앞 순서로', direction: -1 as const, disabled: sameDayIndex === 0},
                                  {
                                    label: '뒤 순서로',
                                    direction: 1 as const,
                                    disabled: sameDayIndex === sameDayPins.length - 1,
                                  },
                                ].map(action => (
                                  <button
                                    key={action.label}
                                    type="button"
                                    disabled={action.disabled || movingPinId === pin.id}
                                    aria-label={`${pin.place.name} ${action.label}`}
                                    onClick={() => onMoveSelected?.(pin, action.direction)}
                                    style={{
                                      minHeight: 32,
                                      borderLeft: action.direction === 1 ? `1px solid ${ink}` : 0,
                                      background: canvas,
                                      color: ink,
                                      cursor: action.disabled ? 'not-allowed' : 'pointer',
                                      fontSize: 9,
                                      fontWeight: 900,
                                      opacity: action.disabled ? 0.4 : 1,
                                    }}
                                  >
                                    {action.direction === -1 ? '↑' : '↓'} {action.label}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </aside>
      ) : null}

      <button
        type="button"
        className="place-board-toggle"
        aria-expanded={isOpen}
        onClick={() =>
          setIsOpen(value => {
            const next = !value;
            onOpenChange?.(next);
            return next;
          })
        }
        style={{
          position: 'fixed',
          right: 16,
          bottom: 'calc(28px + env(safe-area-inset-bottom))',
          zIndex: UI_LAYERS.placeBoardToggle,
          display: 'grid',
          gridTemplateColumns: '28px 1fr',
          alignItems: 'center',
          gap: 9,
          minWidth: 158,
          padding: '9px 11px',
          border: `2px solid ${ink}`,
          borderRadius: 5,
          background: isOpen ? orange : cobalt,
          boxShadow: `4px 4px 0 ${ink}`,
          color: isOpen ? ink : white,
          cursor: 'pointer',
          textAlign: 'left',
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
            background: isOpen ? butter : mint,
            color: ink,
            fontSize: 12,
            fontWeight: 950,
          }}
        >
          {plannedCount}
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
            PLACE BOARD
          </span>
          <strong style={{display: 'block', fontSize: 11, fontWeight: 900, lineHeight: 1.2}}>
            {isOpen ? '지도 넓게 보기' : '장소 보드 열기'}
          </strong>
        </span>
      </button>

      <style>{`
        @media (max-width: 720px) {
          .place-board {
            top: 82px !important;
            right: 8px !important;
            bottom: calc(90px + env(safe-area-inset-bottom)) !important;
            left: 8px !important;
            width: auto !important;
          }

          .place-board-toggle {
            right: 8px !important;
            bottom: calc(28px + env(safe-area-inset-bottom)) !important;
          }
        }
      `}</style>
    </>
  );
}
