'use client';

import {useEffect, useMemo, useState} from 'react';
import type {Board, Pin, SetPinPlanningRequest, UpdateBoardScheduleRequest} from '@pin-to-gather/protocol';
import {PIN_COLORS} from '@pin-to-gather/ui';
import {UI_LAYERS} from '@/lib/layers';
import {buildNaverRouteLink} from '@/lib/naverMapLink';
import {
  currentTripDate,
  enumerateTripDates,
  formatTripDate,
  nextIncompletePin,
  scheduledPinsForDate,
} from '@/lib/tripSchedule';
import {planningCategoryLabel} from '@/lib/placePlanning';
import {showErrorToast, showToast} from '@/lib/toast';

const {ink, canvas, cobalt, mint, orange, butter, sky, white} = PIN_COLORS;

export interface TripPlannerProps {
  board: Board;
  pins: Pin[];
  activeDate: string | null;
  isConnected: boolean;
  onActiveDateChange: (date: string | null) => void;
  onUpdateSchedule: (schedule: UpdateBoardScheduleRequest) => Promise<unknown>;
  onSetPlanning: (pinId: number, change: SetPinPlanningRequest) => Promise<unknown>;
  onSwapPins: (pin: Pin, target: Pin) => Promise<unknown>;
  onSelectPin: (pin: Pin) => void;
  onClose: () => void;
}

const fieldStyle = {
  width: '100%',
  minHeight: 38,
  padding: '7px 9px',
  border: `2px solid ${ink}`,
  borderRadius: 4,
  background: white,
  color: ink,
  fontSize: 11,
  fontWeight: 800,
} as const;

const smallButtonStyle = {
  minHeight: 34,
  padding: '7px 9px',
  border: `2px solid ${ink}`,
  borderRadius: 4,
  boxShadow: `2px 2px 0 ${ink}`,
  color: ink,
  cursor: 'pointer',
  fontSize: 9,
  fontWeight: 950,
} as const;

export function TripPlanner({
  board,
  pins,
  activeDate,
  isConnected,
  onActiveDateChange,
  onUpdateSchedule,
  onSetPlanning,
  onSwapPins,
  onSelectPin,
  onClose,
}: TripPlannerProps) {
  const [startDate, setStartDate] = useState(board.startDate ?? '');
  const [endDate, setEndDate] = useState(board.endDate ?? '');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [draggedPinId, setDraggedPinId] = useState<number | null>(null);
  const dates = useMemo(() => enumerateTripDates(board.startDate, board.endDate), [board.endDate, board.startDate]);
  const today = currentTripDate(board.startDate, board.endDate);
  const unassignedPins = useMemo(() => scheduledPinsForDate(pins, null), [pins]);
  const dayPins = useMemo(() => scheduledPinsForDate(pins, activeDate), [activeDate, pins]);
  const selectedCount = pins.filter(pin => pin.state === 'pinned' && pin.bucket === 'selected').length;
  const nextPin = activeDate ? nextIncompletePin(dayPins) : null;
  const completedCount = dayPins.filter(pin => pin.completedAt).length;

  useEffect(() => {
    setStartDate(board.startDate ?? '');
    setEndDate(board.endDate ?? '');
  }, [board.endDate, board.startDate]);

  const run = async (key: string, task: () => Promise<unknown>, successMessage: string) => {
    setBusyKey(key);
    try {
      await task();
      showToast(successMessage);
    } catch (error) {
      showErrorToast(error, '여행 일정을 변경하지 못했습니다');
    } finally {
      setBusyKey(null);
    }
  };

  const saveDates = () =>
    run(
      'dates',
      () => onUpdateSchedule({startDate, endDate}),
      startDate && endDate ? '여행 날짜를 저장했어요' : '여행 날짜를 비웠어요',
    );

  const movePin = (pin: Pin, direction: -1 | 1) => {
    const index = dayPins.findIndex(item => item.id === pin.id);
    const target = dayPins[index + direction];
    if (!target) return;
    void run(`move-${pin.id}`, () => onSwapPins(pin, target), '방문 순서를 바꿨어요');
  };

  const dropPin = (target: Pin) => {
    if (draggedPinId == null || draggedPinId === target.id) return;
    const source = dayPins.find(pin => pin.id === draggedPinId);
    if (source) void run(`move-${source.id}`, () => onSwapPins(source, target), '방문 순서를 바꿨어요');
    setDraggedPinId(null);
  };

  return (
    <aside
      className="trip-planner"
      data-testid="trip-planner"
      aria-label="여행 일정"
      style={{
        position: 'fixed',
        top: 92,
        right: 16,
        bottom: 24,
        zIndex: UI_LAYERS.tripPlanner,
        display: 'flex',
        width: 'min(430px, calc(100vw - 32px))',
        flexDirection: 'column',
        overflow: 'hidden',
        border: `2px solid ${ink}`,
        borderRadius: 8,
        background: canvas,
        boxShadow: `7px 7px 0 ${ink}`,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '13px 14px',
          borderBottom: `2px solid ${ink}`,
          background: today ? mint : butter,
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
            {today ? 'LIVE TRIP MODE' : 'TRIP SCHEDULE'}
          </span>
          <strong style={{fontSize: 18, fontWeight: 950, letterSpacing: '-0.04em'}}>
            {today ? '오늘 일정' : '여행 일정'}
          </strong>
        </div>
        <button
          type="button"
          aria-label="여행 일정 닫기"
          onClick={onClose}
          style={{...smallButtonStyle, width: 34, minHeight: 34, padding: 0, background: orange, fontSize: 18}}
        >
          ×
        </button>
      </header>

      <div style={{display: 'flex', flex: 1, flexDirection: 'column', gap: 12, overflowY: 'auto', padding: 13}}>
        <section
          aria-label="여행 날짜 설정"
          style={{
            display: 'grid',
            gap: 8,
            padding: 11,
            border: `2px solid ${ink}`,
            borderRadius: 5,
            background: white,
          }}
        >
          <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
            <strong style={{fontSize: 12, fontWeight: 950}}>여행 날짜</strong>
            {board.startDate && board.endDate ? (
              <span style={{fontSize: 9, fontWeight: 800, color: '#625D6B'}}>
                {dates.length}일 · {selectedCount}곳
              </span>
            ) : null}
          </div>
          <div style={{display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 7}}>
            <input
              type="date"
              aria-label="여행 시작일"
              value={startDate}
              onChange={event => setStartDate(event.target.value)}
              style={fieldStyle}
            />
            <span aria-hidden style={{fontWeight: 950}}>
              →
            </span>
            <input
              type="date"
              aria-label="여행 종료일"
              value={endDate}
              min={startDate || undefined}
              onChange={event => setEndDate(event.target.value)}
              style={fieldStyle}
            />
          </div>
          <div style={{display: 'grid', gridTemplateColumns: '1fr auto', gap: 7}}>
            <button
              type="button"
              data-testid="trip-dates-save"
              disabled={!isConnected || busyKey !== null || Boolean(startDate) !== Boolean(endDate)}
              onClick={() => void saveDates()}
              style={{...smallButtonStyle, background: cobalt, color: white}}
            >
              {busyKey === 'dates' ? '저장 중…' : '날짜 저장'}
            </button>
            {board.startDate ? (
              <button
                type="button"
                aria-label="여행 날짜 지우기"
                disabled={!isConnected || busyKey !== null}
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                  void run('dates', () => onUpdateSchedule({startDate: '', endDate: ''}), '여행 날짜를 비웠어요');
                }}
                style={{...smallButtonStyle, background: canvas}}
              >
                날짜 지우기
              </button>
            ) : null}
          </div>
        </section>

        {dates.length === 0 ? (
          <section
            style={{
              padding: '18px 15px',
              border: `2px dashed ${ink}`,
              borderRadius: 5,
              background: sky,
              textAlign: 'center',
            }}
          >
            <strong style={{display: 'block', marginBottom: 6, fontSize: 14}}>먼저 여행 날짜를 정해주세요</strong>
            <span style={{fontSize: 10, lineHeight: 1.55, fontWeight: 750}}>
              갈 곳을 날짜별로 나누고 지도에서 하루 동선을 볼 수 있어요.
            </span>
          </section>
        ) : (
          <>
            <nav aria-label="여행 일차" style={{display: 'flex', gap: 6, overflowX: 'auto', padding: '2px 2px 5px'}}>
              {dates.map((date, index) => {
                const count = scheduledPinsForDate(pins, date).length;
                const active = activeDate === date;
                return (
                  <button
                    key={date}
                    type="button"
                    data-testid="trip-date-tab"
                    data-date={date}
                    aria-pressed={active}
                    onClick={() => onActiveDateChange(date)}
                    style={{
                      ...smallButtonStyle,
                      flex: '0 0 auto',
                      background: active ? cobalt : white,
                      color: active ? white : ink,
                    }}
                  >
                    {today === date ? '오늘 · ' : ''}
                    {index + 1}일차 ({count})
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="trip-unscheduled-tab"
                aria-pressed={activeDate === null}
                onClick={() => onActiveDateChange(null)}
                style={{
                  ...smallButtonStyle,
                  flex: '0 0 auto',
                  background: activeDate === null ? orange : white,
                }}
              >
                날짜 미정 ({unassignedPins.length})
              </button>
            </nav>

            {activeDate && today === activeDate ? (
              <section
                data-testid="today-trip-summary"
                style={{
                  display: 'grid',
                  gap: 9,
                  padding: 12,
                  border: `2px solid ${ink}`,
                  borderRadius: 5,
                  background: mint,
                  boxShadow: `3px 3px 0 ${ink}`,
                }}
              >
                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
                  <strong style={{fontSize: 12}}>오늘 진행률</strong>
                  <span style={{fontFamily: 'var(--font-geist-mono)', fontSize: 10, fontWeight: 950}}>
                    {completedCount}/{dayPins.length}
                  </span>
                </div>
                {nextPin ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectPin(nextPin)}
                      style={{
                        padding: 10,
                        border: `2px solid ${ink}`,
                        borderRadius: 4,
                        background: white,
                        color: ink,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{display: 'block', marginBottom: 4, fontSize: 9, fontWeight: 850}}>다음 장소</span>
                      <strong style={{display: 'block', fontSize: 15, fontWeight: 950}}>{nextPin.place.name}</strong>
                    </button>
                    <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7}}>
                      <a
                        href={buildNaverRouteLink(nextPin.place)}
                        style={{...smallButtonStyle, background: butter, textAlign: 'center', textDecoration: 'none'}}
                      >
                        ↗ 대중교통
                      </a>
                      <a
                        href={buildNaverRouteLink(nextPin.place, 'walk')}
                        style={{...smallButtonStyle, background: sky, textAlign: 'center', textDecoration: 'none'}}
                      >
                        ↗ 도보
                      </a>
                    </div>
                  </>
                ) : (
                  <strong style={{fontSize: 13}}>오늘 계획한 장소를 모두 방문했어요! ✓</strong>
                )}
              </section>
            ) : null}

            <section aria-label={activeDate ? formatTripDate(activeDate) : '날짜 미정 장소'}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <strong style={{fontSize: 13, fontWeight: 950}}>
                  {activeDate ? formatTripDate(activeDate, dates.indexOf(activeDate)) : '아직 날짜를 정하지 않은 곳'}
                </strong>
                {activeDate ? (
                  <span style={{fontSize: 9, fontWeight: 800, color: '#625D6B'}}>드래그 또는 ↑↓로 순서 변경</span>
                ) : null}
              </div>

              {dayPins.length === 0 ? (
                <div
                  style={{
                    padding: '16px 12px',
                    border: `2px dashed ${ink}`,
                    borderRadius: 5,
                    background: white,
                    fontSize: 10,
                    lineHeight: 1.5,
                    fontWeight: 750,
                    textAlign: 'center',
                  }}
                >
                  {activeDate
                    ? '이 날짜에 넣은 장소가 없어요. ‘날짜 미정’에서 장소를 배치해보세요.'
                    : '갈 곳으로 정한 장소가 모두 날짜에 배치됐어요.'}
                </div>
              ) : (
                <div style={{display: 'grid', gap: 8}}>
                  {dayPins.map((pin, index) => {
                    const busy = busyKey?.endsWith(String(pin.id)) ?? false;
                    return (
                      <article
                        key={pin.id}
                        data-testid="trip-place-card"
                        data-pin-id={pin.id}
                        draggable={Boolean(activeDate)}
                        onDragStart={() => setDraggedPinId(pin.id)}
                        onDragEnd={() => setDraggedPinId(null)}
                        onDragOver={event => event.preventDefault()}
                        onDrop={() => dropPin(pin)}
                        style={{
                          display: 'grid',
                          gap: 8,
                          padding: 10,
                          border: `2px solid ${ink}`,
                          borderRadius: 5,
                          background: pin.completedAt ? '#DDF8EC' : white,
                          boxShadow: `3px 3px 0 ${ink}`,
                          opacity: busy ? 0.65 : 1,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectPin(pin)}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: activeDate ? '30px minmax(0, 1fr)' : 'minmax(0, 1fr)',
                            alignItems: 'center',
                            gap: 9,
                            color: ink,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          {activeDate ? (
                            <span
                              aria-label={`방문 순서 ${index + 1}`}
                              style={{
                                display: 'grid',
                                width: 28,
                                height: 28,
                                placeItems: 'center',
                                border: `2px solid ${ink}`,
                                borderRadius: '50%',
                                background: pin.completedAt ? mint : orange,
                                fontWeight: 950,
                              }}
                            >
                              {pin.completedAt ? '✓' : index + 1}
                            </span>
                          ) : null}
                          <span style={{minWidth: 0}}>
                            <strong
                              style={{
                                display: 'block',
                                overflow: 'hidden',
                                marginBottom: 3,
                                fontSize: 13,
                                fontWeight: 950,
                                textDecoration: pin.completedAt ? 'line-through' : 'none',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {pin.place.name}
                            </strong>
                            <span style={{fontSize: 9, fontWeight: 750, color: '#625D6B'}}>
                              {planningCategoryLabel(pin.planningCategory)} · {pin.place.address}
                            </span>
                          </span>
                        </button>

                        {activeDate ? (
                          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6}}>
                            <button
                              type="button"
                              aria-label={`${pin.place.name} 앞 순서로`}
                              disabled={index === 0 || busyKey !== null}
                              onClick={() => movePin(pin, -1)}
                              style={{...smallButtonStyle, background: canvas, opacity: index === 0 ? 0.4 : 1}}
                            >
                              ↑ 앞
                            </button>
                            <button
                              type="button"
                              aria-label={`${pin.place.name} 뒤 순서로`}
                              disabled={index === dayPins.length - 1 || busyKey !== null}
                              onClick={() => movePin(pin, 1)}
                              style={{
                                ...smallButtonStyle,
                                background: canvas,
                                opacity: index === dayPins.length - 1 ? 0.4 : 1,
                              }}
                            >
                              ↓ 뒤
                            </button>
                            <button
                              type="button"
                              aria-label={`${pin.place.name} ${pin.completedAt ? '방문 완료 취소' : '방문 완료'}`}
                              disabled={!isConnected || busyKey !== null}
                              onClick={() =>
                                void run(
                                  `complete-${pin.id}`,
                                  () => onSetPlanning(pin.id, {completed: !pin.completedAt}),
                                  pin.completedAt ? '방문 완료를 취소했어요' : '방문 완료로 표시했어요',
                                )
                              }
                              style={{...smallButtonStyle, background: pin.completedAt ? mint : butter}}
                            >
                              {pin.completedAt ? '✓ 완료' : '완료'}
                            </button>
                          </div>
                        ) : (
                          <label
                            style={{display: 'grid', gridTemplateColumns: 'auto 1fr', alignItems: 'center', gap: 8}}
                          >
                            <span style={{fontSize: 9, fontWeight: 900}}>날짜 배치</span>
                            <select
                              aria-label={`${pin.place.name} 날짜 선택`}
                              defaultValue=""
                              disabled={!isConnected || busyKey !== null}
                              onChange={event => {
                                if (!event.target.value) return;
                                void run(
                                  `schedule-${pin.id}`,
                                  () => onSetPlanning(pin.id, {scheduledDate: event.target.value}),
                                  `${formatTripDate(event.target.value)}에 넣었어요`,
                                );
                              }}
                              style={fieldStyle}
                            >
                              <option value="" disabled>
                                날짜를 선택하세요
                              </option>
                              {dates.map((date, dateIndex) => (
                                <option key={date} value={date}>
                                  {formatTripDate(date, dateIndex)}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        {activeDate ? (
                          <button
                            type="button"
                            disabled={!isConnected || busyKey !== null}
                            onClick={() =>
                              void run(
                                `unschedule-${pin.id}`,
                                () => onSetPlanning(pin.id, {scheduledDate: ''}),
                                '날짜 미정으로 옮겼어요',
                              )
                            }
                            style={{
                              minHeight: 28,
                              background: 'transparent',
                              color: '#625D6B',
                              cursor: 'pointer',
                              fontSize: 9,
                              fontWeight: 850,
                              textDecoration: 'underline',
                            }}
                          >
                            날짜 미정으로 옮기기
                          </button>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <style>{`
        @media (max-width: 720px) {
          .trip-planner {
            top: 82px !important;
            right: 8px !important;
            bottom: calc(8px + env(safe-area-inset-bottom)) !important;
            left: 8px !important;
            width: auto !important;
          }
        }
      `}</style>
    </aside>
  );
}
