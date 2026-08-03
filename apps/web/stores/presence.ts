import {createStore, type StoreApi} from 'zustand/vanilla';
import type {Bounds, LatLng, PresenceEntry, SearchActivity, User, ViewportState} from '@pin-to-gather/protocol';

/** search_activity 피드에 보관하는 최근 항목 수. */
export const SEARCH_FEED_LIMIT = 10;

export interface PresenceState {
  selfId: string | null;
  /** 자신을 제외한 참여자. userId → User. */
  participants: Record<string, User>;
  viewports: Record<string, ViewportState>;
  cursors: Record<string, LatLng>;
  /** 최신순(맨 앞이 최근). */
  searchFeed: SearchActivity[];
}

export interface PresenceActions {
  /** welcome 메시지 — presence 전체를 이 스냅샷으로 리셋한다. */
  applyWelcome: (self: User, participants: PresenceEntry[]) => void;
  applyUserJoined: (user: User) => void;
  applyUserLeft: (userId: string) => void;
  applyViewport: (userId: string, bounds: Bounds, zoom: number) => void;
  applyCursor: (userId: string, pos: LatLng) => void;
  applySearchActivity: (activity: SearchActivity) => void;
  reset: () => void;
}

export type PresenceStore = PresenceState & PresenceActions;

function initialState(): PresenceState {
  return {selfId: null, participants: {}, viewports: {}, cursors: {}, searchFeed: []};
}

/**
 * presence 상태를 담는 zustand vanilla 스토어. React 바인딩 없이 getState()/액션 호출만으로
 * 완전히 테스트 가능하다(welcome 리셋·미지 userId 무시·멀티탭 멱등성·피드 상한).
 * 보드마다(useBoardSocket 마운트 시) 새 인스턴스를 만들어 쓴다 — 스토어 자체는 싱글턴이 아니다.
 */
export function createPresenceStore(): StoreApi<PresenceStore> {
  return createStore<PresenceStore>((set, get) => ({
    ...initialState(),

    applyWelcome: (self, participants) => {
      const next = initialState();
      next.selfId = self.id;
      for (const entry of participants) {
        if (entry.user.id === self.id) continue; // 방어적: 서버가 이미 제외하지만 재확인
        next.participants[entry.user.id] = entry.user;
        if (entry.viewport) next.viewports[entry.user.id] = entry.viewport;
        if (entry.cursor) next.cursors[entry.user.id] = entry.cursor;
      }
      set(next);
    },

    applyUserJoined: user => {
      if (user.id === get().selfId) return;
      set(state => ({participants: {...state.participants, [user.id]: user}}));
    },

    applyUserLeft: userId => {
      set(state => {
        if (!(userId in state.participants)) return state; // 미지 userId 무시
        const participants = {...state.participants};
        const viewports = {...state.viewports};
        const cursors = {...state.cursors};
        delete participants[userId];
        delete viewports[userId];
        delete cursors[userId];
        return {participants, viewports, cursors};
      });
    },

    applyViewport: (userId, bounds, zoom) => {
      set(state => {
        if (!(userId in state.participants)) return state; // 미지 userId 무시
        return {viewports: {...state.viewports, [userId]: {bounds, zoom}}};
      });
    },

    applyCursor: (userId, pos) => {
      set(state => {
        if (!(userId in state.participants)) return state; // 미지 userId 무시
        return {cursors: {...state.cursors, [userId]: pos}};
      });
    },

    applySearchActivity: activity => {
      set(state => ({searchFeed: [activity, ...state.searchFeed].slice(0, SEARCH_FEED_LIMIT)}));
    },

    reset: () => set(initialState()),
  }));
}
