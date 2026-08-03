import {describe, expect, it} from 'vitest';
import type {Pin, PinEvaluation} from '@pin-to-gather/protocol';
import {PLACE_BUCKET_COLORS, bucketLabel, countPinReactions, groupPlannedPins} from './placePlanning';

function makeEvaluation(reaction: PinEvaluation['reaction'], id: string): PinEvaluation {
  return {
    user: {id, nickname: id, color: '#000000'},
    reaction,
    note: '',
    updatedAt: '2026-07-31T00:00:00Z',
  };
}

function makePin(
  id: number,
  bucket: Pin['bucket'],
  state: Pin['state'] = 'pinned',
  visitOrder = 0,
  scheduledDate?: string,
): Pin {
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
    state,
    bucket,
    planningCategory: 'cafe',
    visitOrder,
    scheduledDate,
    evaluations: [],
    firstViewedBy: 'user-1',
    favoriteCount: 0,
    createdAt: '2026-07-31T00:00:00Z',
  };
}

describe('countPinReactions', () => {
  it('평가별 인원수를 센다', () => {
    expect(
      countPinReactions([
        makeEvaluation('want', 'a'),
        makeEvaluation('want', 'b'),
        makeEvaluation('okay', 'c'),
        makeEvaluation('pass', 'd'),
      ]),
    ).toEqual({want: 2, okay: 1, pass: 1});
  });

  it('갈 곳은 공동 방문 순서대로 정렬한다', () => {
    const grouped = groupPlannedPins([
      makePin(1, 'selected', 'pinned', 3),
      makePin(2, 'selected', 'pinned', 1),
      makePin(3, 'selected', 'pinned', 2),
    ]);

    expect(grouped.selected.map(pin => pin.id)).toEqual([2, 3, 1]);
  });

  it('갈 곳은 날짜별로 묶은 뒤 각 날짜의 방문 순서대로 정렬한다', () => {
    const grouped = groupPlannedPins([
      makePin(1, 'selected', 'pinned', 1, '2026-08-04'),
      makePin(2, 'selected', 'pinned', 2, '2026-08-03'),
      makePin(3, 'selected', 'pinned', 1, '2026-08-03'),
      makePin(4, 'selected', 'pinned', 1),
    ]);

    expect(grouped.selected.map(pin => pin.id)).toEqual([3, 2, 1, 4]);
  });
});

describe('groupPlannedPins', () => {
  it('보드에 담긴 장소만 그룹 상태별로 분류한다', () => {
    const grouped = groupPlannedPins([
      makePin(1, 'selected'),
      makePin(2, 'candidate'),
      makePin(3, 'candidate'),
      makePin(4, 'inbox', 'trace'),
    ]);

    expect(grouped.selected.map(pin => pin.id)).toEqual([1]);
    expect(grouped.candidate.map(pin => pin.id)).toEqual([2, 3]);
    expect(grouped.inbox).toEqual([]);
  });
});

describe('장소 상태 표시', () => {
  it('상태 이름과 자연스러운 스펙트럼 색상을 반환한다', () => {
    expect(bucketLabel('selected')).toBe('갈 곳');
    expect(bucketLabel('candidate')).toBe('유력 후보');
    expect(Object.keys(PLACE_BUCKET_COLORS)).toEqual(['selected', 'candidate', 'inbox', 'later', 'excluded']);
    expect(new Set(Object.values(PLACE_BUCKET_COLORS)).size).toBe(5);
  });
});
