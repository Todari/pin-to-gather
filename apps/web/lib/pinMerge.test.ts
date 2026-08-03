import {describe, expect, it} from 'vitest';
import type {FavoriteChanged, Pin} from '@pin-to-gather/protocol';
import {applyFavoriteChanged, mergePinUpserted} from './pinMerge';

function makePin(overrides: Partial<Pin> = {}): Pin {
  return {
    id: 1,
    boardId: 'board-1',
    place: {
      placeId: 'place-1',
      name: '카페',
      address: '서울시 중구',
      location: {lat: 37.5, lng: 127},
      category: '카페',
    },
    state: 'trace',
    bucket: 'inbox',
    planningCategory: 'other',
    visitOrder: 0,
    evaluations: [],
    firstViewedBy: 'user-1',
    favoriteCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeFavoriteChanged(overrides: Partial<FavoriteChanged> = {}): FavoriteChanged {
  return {
    type: 'favorite_changed',
    pinId: 1,
    userId: 'user-1',
    favorited: true,
    favoriteCount: 1,
    ...overrides,
  };
}

describe('mergePinUpserted', () => {
  it('처음 보는 핀은 그대로 추가한다', () => {
    const pin = makePin({favoritedByMe: true});

    const next = mergePinUpserted([], pin);

    expect(next).toEqual([pin]);
  });

  it('브로드캐스트(favoritedByMe 없음)는 기존 로컬 favoritedByMe를 보존한다', () => {
    const existing = makePin({favoritedByMe: true, favoriteCount: 1});
    // 브로드캐스트에는 favoritedByMe 필드가 아예 없다(서버가 omitempty로 생략)
    const broadcast = makePin({state: 'pinned', favoriteCount: 1});
    delete broadcast.favoritedByMe;

    const next = mergePinUpserted([existing], broadcast);

    expect(next).toHaveLength(1);
    expect(next[0]).toEqual({...broadcast, favoritedByMe: true});
  });

  it('REST 응답처럼 favoritedByMe가 명시되면 그 값으로 치환한다(기존 값 무시)', () => {
    const existing = makePin({favoritedByMe: true});
    const restResponse = makePin({favoritedByMe: false, state: 'pinned'});

    const next = mergePinUpserted([existing], restResponse);

    expect(next[0]).toEqual(restResponse);
  });

  it('기존에 없던 핀에 favoritedByMe 없는 브로드캐스트가 오면 undefined로 남는다', () => {
    const broadcast = makePin();
    delete broadcast.favoritedByMe;

    const next = mergePinUpserted([], broadcast);

    expect(next[0]!.favoritedByMe).toBeUndefined();
  });

  it('다른 핀들의 순서와 내용은 그대로 유지한다', () => {
    const pinA = makePin({id: 1});
    const pinB = makePin({id: 2, place: {...makePin().place, placeId: 'place-2'}});
    const updatedA = makePin({id: 1, state: 'pinned'});

    const next = mergePinUpserted([pinA, pinB], updatedA);

    expect(next.map(p => p.id)).toEqual([1, 2]);
    expect(next[0]!.state).toBe('pinned');
    expect(next[1]).toEqual(pinB);
  });

  it('원본 배열을 변형하지 않는다', () => {
    const pins = [makePin({id: 1})];
    const snapshot = [...pins];

    mergePinUpserted(pins, makePin({id: 1, state: 'pinned'}));

    expect(pins).toEqual(snapshot);
  });
});

describe('applyFavoriteChanged', () => {
  it('본인 행위면 favoritedByMe를 이벤트 값으로, favoriteCount를 절대값으로 갱신한다', () => {
    const existing = makePin({id: 1, favoritedByMe: false, favoriteCount: 0});
    const event = makeFavoriteChanged({pinId: 1, userId: 'user-1', favorited: true, favoriteCount: 3});

    const next = applyFavoriteChanged([existing], event, 'user-1');

    expect(next[0]).toEqual({...existing, favoritedByMe: true, favoriteCount: 3});
  });

  it('남의 행위면 favoritedByMe는 유지하고 favoriteCount만 갱신한다', () => {
    const existing = makePin({id: 1, favoritedByMe: true, favoriteCount: 1});
    const event = makeFavoriteChanged({pinId: 1, userId: 'other-user', favorited: true, favoriteCount: 2});

    const next = applyFavoriteChanged([existing], event, 'user-1');

    expect(next[0]).toEqual({...existing, favoritedByMe: true, favoriteCount: 2});
  });

  it('selfId가 null이면 남의 행위로 취급해 favoritedByMe를 유지한다', () => {
    const existing = makePin({id: 1, favoritedByMe: false, favoriteCount: 0});
    const event = makeFavoriteChanged({pinId: 1, userId: 'user-1', favorited: true, favoriteCount: 1});

    const next = applyFavoriteChanged([existing], event, null);

    expect(next[0]!.favoritedByMe).toBe(false);
    expect(next[0]!.favoriteCount).toBe(1);
  });

  it('모르는 pinId는 무시한다(배열 불변)', () => {
    const existing = makePin({id: 1});
    const event = makeFavoriteChanged({pinId: 999});

    const next = applyFavoriteChanged([existing], event, 'user-1');

    expect(next).toEqual([existing]);
  });

  it('같은 이벤트를 두 번 적용해도 결과가 같다(멱등)', () => {
    const existing = makePin({id: 1, favoritedByMe: false, favoriteCount: 0});
    const event = makeFavoriteChanged({pinId: 1, userId: 'user-1', favorited: true, favoriteCount: 1});

    const once = applyFavoriteChanged([existing], event, 'user-1');
    const twice = applyFavoriteChanged(once, event, 'user-1');

    expect(twice).toEqual(once);
  });

  it('원본 배열을 변형하지 않는다', () => {
    const pins = [makePin({id: 1, favoriteCount: 0})];
    const snapshot = JSON.parse(JSON.stringify(pins));

    applyFavoriteChanged(pins, makeFavoriteChanged({pinId: 1, favoriteCount: 5}), 'user-1');

    expect(pins).toEqual(snapshot);
  });
});
