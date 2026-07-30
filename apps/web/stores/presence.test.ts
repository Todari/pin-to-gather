import {beforeEach, describe, expect, it} from 'vitest';
import type {PresenceEntry, User} from '@pin-to-gather/protocol';
import type {StoreApi} from 'zustand/vanilla';
import {createPresenceStore, SEARCH_FEED_LIMIT, type PresenceStore} from './presence';

const SELF: User = {id: 'self-1', nickname: '나', color: '#000000'};
const ALICE: User = {id: 'alice', nickname: '앨리스', color: '#ff0000'};
const BOB: User = {id: 'bob', nickname: '밥', color: '#00ff00'};

function participantsOf(store: StoreApi<PresenceStore>): User[] {
  return Object.values(store.getState().participants);
}

describe('presence 스토어', () => {
  let store: StoreApi<PresenceStore>;

  beforeEach(() => {
    store = createPresenceStore();
  });

  it('초기 상태는 비어있다', () => {
    const state = store.getState();
    expect(state.participants).toEqual({});
    expect(state.viewports).toEqual({});
    expect(state.cursors).toEqual({});
    expect(state.searchFeed).toEqual([]);
  });

  describe('welcome 리셋', () => {
    it('참여자 목록과 뷰포트/커서 스냅샷으로 상태를 리셋한다', () => {
      const entries: PresenceEntry[] = [
        {user: ALICE, viewport: {bounds: {minLat: 0, minLng: 0, maxLat: 1, maxLng: 1}, zoom: 10}},
        {user: BOB, cursor: {lat: 1, lng: 2}},
      ];

      store.getState().applyWelcome(SELF, entries);

      const state = store.getState();
      expect(participantsOf(store)).toEqual(expect.arrayContaining([ALICE, BOB]));
      expect(state.viewports[ALICE.id]).toEqual({bounds: {minLat: 0, minLng: 0, maxLat: 1, maxLng: 1}, zoom: 10});
      expect(state.cursors[BOB.id]).toEqual({lat: 1, lng: 2});
      expect(state.participants[SELF.id]).toBeUndefined();
    });

    it('이전 세션의 상태를 완전히 덮어쓴다(잔여 참여자 제거)', () => {
      store.getState().applyWelcome(SELF, [{user: ALICE}]);
      store.getState().applyWelcome(SELF, [{user: BOB}]);

      expect(participantsOf(store)).toEqual([BOB]);
    });

    it('참여자 배열에 자기 자신이 포함돼도 방어적으로 제외한다', () => {
      store.getState().applyWelcome(SELF, [{user: SELF}, {user: ALICE}]);

      expect(participantsOf(store)).toEqual([ALICE]);
    });
  });

  describe('user_joined / user_left', () => {
    it('user_joined는 참여자를 추가한다', () => {
      store.getState().applyWelcome(SELF, []);
      store.getState().applyUserJoined(ALICE);

      expect(participantsOf(store)).toEqual([ALICE]);
    });

    it('멀티탭: 같은 userId의 user_joined가 중복 도착해도 참여자는 하나로 유지된다', () => {
      store.getState().applyWelcome(SELF, []);
      store.getState().applyUserJoined(ALICE);
      store.getState().applyUserJoined(ALICE);

      expect(participantsOf(store)).toEqual([ALICE]);
    });

    it('user_left는 참여자와 그 뷰포트/커서를 제거한다', () => {
      store.getState().applyWelcome(SELF, [{user: ALICE, cursor: {lat: 1, lng: 1}}]);
      store.getState().applyUserLeft(ALICE.id);

      const state = store.getState();
      expect(state.participants).toEqual({});
      expect(state.cursors).toEqual({});
    });

    it('미지 userId의 user_left는 무시한다', () => {
      store.getState().applyWelcome(SELF, [{user: ALICE}]);
      store.getState().applyUserLeft('unknown-user');

      expect(participantsOf(store)).toEqual([ALICE]);
    });
  });

  describe('viewport / cursor 갱신', () => {
    it('알려진 참여자의 viewport/cursor를 갱신한다', () => {
      store.getState().applyWelcome(SELF, [{user: ALICE}]);
      store.getState().applyViewport(ALICE.id, {minLat: 0, minLng: 0, maxLat: 1, maxLng: 1}, 12);
      store.getState().applyCursor(ALICE.id, {lat: 3, lng: 4});

      const state = store.getState();
      expect(state.viewports[ALICE.id]).toEqual({bounds: {minLat: 0, minLng: 0, maxLat: 1, maxLng: 1}, zoom: 12});
      expect(state.cursors[ALICE.id]).toEqual({lat: 3, lng: 4});
    });

    it('미지 userId의 viewport/cursor는 무시한다', () => {
      store.getState().applyWelcome(SELF, []);
      store.getState().applyViewport('unknown', {minLat: 0, minLng: 0, maxLat: 1, maxLng: 1}, 12);
      store.getState().applyCursor('unknown', {lat: 3, lng: 4});

      const state = store.getState();
      expect(state.viewports).toEqual({});
      expect(state.cursors).toEqual({});
    });
  });

  describe('검색 피드', () => {
    it('검색 활동을 최신순으로 누적한다', () => {
      store
        .getState()
        .applySearchActivity({type: 'search_activity', userId: ALICE.id, query: '이천', at: '2026-01-01T00:00:00Z'});
      store
        .getState()
        .applySearchActivity({type: 'search_activity', userId: BOB.id, query: '제주', at: '2026-01-01T00:00:01Z'});

      expect(store.getState().searchFeed.map(a => a.query)).toEqual(['제주', '이천']);
    });

    it(`최근 ${SEARCH_FEED_LIMIT}건까지만 유지한다`, () => {
      for (let i = 0; i < SEARCH_FEED_LIMIT + 5; i++) {
        store.getState().applySearchActivity({type: 'search_activity', userId: ALICE.id, query: `q${i}`, at: `t${i}`});
      }

      const feed = store.getState().searchFeed;
      expect(feed).toHaveLength(SEARCH_FEED_LIMIT);
      expect(feed[0]!.query).toBe(`q${SEARCH_FEED_LIMIT + 4}`);
      expect(feed[SEARCH_FEED_LIMIT - 1]!.query).toBe('q5');
    });
  });

  it('reset은 모든 상태를 초기값으로 되돌린다', () => {
    store.getState().applyWelcome(SELF, [{user: ALICE, cursor: {lat: 1, lng: 1}}]);
    store.getState().applySearchActivity({type: 'search_activity', userId: ALICE.id, query: '이천', at: 't0'});

    store.getState().reset();

    const state = store.getState();
    expect(state.selfId).toBeNull();
    expect(state.participants).toEqual({});
    expect(state.viewports).toEqual({});
    expect(state.cursors).toEqual({});
    expect(state.searchFeed).toEqual([]);
  });
});
