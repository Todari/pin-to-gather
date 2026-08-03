import {describe, expect, it} from 'vitest';
import type {Pin} from '@pin-to-gather/protocol';
import {
  currentTripDate,
  enumerateTripDates,
  formatTripDate,
  nextIncompletePin,
  scheduledPinsForDate,
  toISODate,
} from './tripSchedule';

function makePin(id: number, scheduledDate?: string, visitOrder = 0, completedAt?: string): Pin {
  return {
    id,
    boardId: 'board-1',
    place: {
      placeId: `place-${id}`,
      name: `장소 ${id}`,
      address: '서울',
      location: {lat: 37.5, lng: 127},
      category: '카페',
    },
    state: 'pinned',
    bucket: 'selected',
    planningCategory: 'cafe',
    visitOrder,
    scheduledDate,
    completedAt,
    evaluations: [],
    firstViewedBy: 'user-1',
    favoriteCount: 0,
    createdAt: `2026-07-${String(id).padStart(2, '0')}T00:00:00Z`,
  };
}

describe('tripSchedule', () => {
  it('여행 날짜를 시작일부터 종료일까지 열거한다', () => {
    expect(enumerateTripDates('2026-08-03', '2026-08-05')).toEqual(['2026-08-03', '2026-08-04', '2026-08-05']);
    expect(enumerateTripDates('2026-08-05', '2026-08-03')).toEqual([]);
  });

  it('로컬 날짜를 ISO와 한국어 일차 레이블로 표시한다', () => {
    expect(toISODate(new Date(2026, 7, 3))).toBe('2026-08-03');
    expect(formatTripDate('2026-08-03', 0)).toMatch(/^1일차 · 8월 3일/);
  });

  it('오늘이 여행 기간 안일 때만 오늘 날짜를 반환한다', () => {
    expect(currentTripDate('2026-08-03', '2026-08-05', new Date(2026, 7, 4, 12))).toBe('2026-08-04');
    expect(currentTripDate('2026-08-03', '2026-08-05', new Date(2026, 7, 6, 12))).toBeNull();
  });

  it('날짜별 장소를 순서대로 정렬하고 다음 미완료 장소를 찾는다', () => {
    const pins = [makePin(1, '2026-08-03', 2), makePin(2, '2026-08-03', 1, '2026-08-03T10:00:00Z'), makePin(3)];
    expect(scheduledPinsForDate(pins, '2026-08-03').map(pin => pin.id)).toEqual([2, 1]);
    expect(scheduledPinsForDate(pins, null).map(pin => pin.id)).toEqual([3]);
    expect(nextIncompletePin(scheduledPinsForDate(pins, '2026-08-03'))?.id).toBe(1);
  });
});
