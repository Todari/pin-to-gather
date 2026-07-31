'use client';

import {useCallback} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  FavoriteChanged,
  Pin,
  SetPinPlanningRequest,
  SetPinStateRequest,
  UpsertPinEvaluationRequest,
  UpsertPinRequest,
} from '@pin-to-gather/protocol';
import {apiFetch} from '@/lib/api';
import {applyFavoriteChanged, mergePinUpserted} from '@/lib/pinMerge';

export function pinsQueryKey(boardUuid: string) {
  return ['pins', boardUuid] as const;
}

export interface UsePinsResult {
  pins: Pin[];
  isPending: boolean;
  error: Error | null;
  /** pin_upserted 브로드캐스트(본인 포함)와 POST/PATCH 응답을 동일한 병합 규칙으로 반영한다(멱등). */
  upsertPin: (pin: Pin) => void;
  /** favorite_changed 스냅샷을 반영한다. */
  applyFavorite: (event: FavoriteChanged, selfId: string | null) => void;
  /** 재연결 시 끊긴 동안 누락된 핀 변경을 서버 스냅샷으로 다시 맞춘다. */
  revalidate: () => Promise<void>;
  /** 장소 방문을 기록한다(trace 자동 생성/갱신) — 상세 시트가 열릴 때 호출한다. */
  visitPlace: (placeId: string) => Promise<Pin>;
  /** 핀 상태를 전환한다(trace ↔ pinned). */
  setPinState: (pinId: number, state: 'trace' | 'pinned') => Promise<Pin>;
  /** 보드에 담긴 장소의 그룹 또는 방문 카테고리만 원자적으로 갱신한다. */
  setPlanning: (pinId: number, change: SetPinPlanningRequest) => Promise<Pin>;
  /** 내 평가와 한 줄 메모를 생성하거나 갱신한다. */
  setEvaluation: (
    pinId: number,
    reaction: UpsertPinEvaluationRequest['reaction'],
    note: string,
  ) => Promise<Pin>;
  /** 내 평가를 삭제한다. */
  clearEvaluation: (pinId: number) => Promise<Pin>;
  /** 즐겨찾기를 토글한다 — 반영은 본인에게도 오는 favorite_changed 브로드캐스트를 통해 이뤄진다. */
  setFavorite: (pinId: number, favorited: boolean) => Promise<void>;
}

/** 보드의 핀 목록을 TanStack Query로 관리하고, WS 브로드캐스트/REST 응답을 같은 병합 규칙으로 캐시에 반영한다. */
export function usePins(boardUuid: string): UsePinsResult {
  const queryClient = useQueryClient();

  const {data, isPending, error} = useQuery({
    queryKey: pinsQueryKey(boardUuid),
    queryFn: () => apiFetch<{items: Pin[]}>(`/api/boards/${boardUuid}/pins`).then(res => res.items),
  });

  const upsertPin = useCallback(
    (pin: Pin) => {
      queryClient.setQueryData<Pin[]>(pinsQueryKey(boardUuid), current => mergePinUpserted(current ?? [], pin));
    },
    [queryClient, boardUuid],
  );

  const applyFavorite = useCallback(
    (event: FavoriteChanged, selfId: string | null) => {
      queryClient.setQueryData<Pin[]>(pinsQueryKey(boardUuid), current =>
        applyFavoriteChanged(current ?? [], event, selfId),
      );
    },
    [queryClient, boardUuid],
  );

  const revalidate = useCallback(async () => {
    await queryClient.invalidateQueries({queryKey: pinsQueryKey(boardUuid), exact: true, refetchType: 'active'});
  }, [queryClient, boardUuid]);

  const visitPlace = useCallback(
    async (placeId: string) => {
      const pin = await apiFetch<Pin>(`/api/boards/${boardUuid}/pins`, {
        method: 'POST',
        body: JSON.stringify({placeId} satisfies UpsertPinRequest),
      });
      upsertPin(pin);
      return pin;
    },
    [boardUuid, upsertPin],
  );

  const setPinState = useCallback(
    async (pinId: number, state: 'trace' | 'pinned') => {
      const pin = await apiFetch<Pin>(`/api/pins/${pinId}`, {
        method: 'PATCH',
        body: JSON.stringify({state} satisfies SetPinStateRequest),
      });
      upsertPin(pin);
      return pin;
    },
    [upsertPin],
  );

  const setPlanning = useCallback(
    async (pinId: number, change: SetPinPlanningRequest) => {
      const pin = await apiFetch<Pin>(`/api/pins/${pinId}/planning`, {
        method: 'PATCH',
        body: JSON.stringify(change),
      });
      upsertPin(pin);
      return pin;
    },
    [upsertPin],
  );

  const setEvaluation = useCallback(
    async (pinId: number, reaction: UpsertPinEvaluationRequest['reaction'], note: string) => {
      const pin = await apiFetch<Pin>(`/api/pins/${pinId}/evaluation`, {
        method: 'PUT',
        body: JSON.stringify({reaction, note} satisfies UpsertPinEvaluationRequest),
      });
      upsertPin(pin);
      return pin;
    },
    [upsertPin],
  );

  const clearEvaluation = useCallback(
    async (pinId: number) => {
      const pin = await apiFetch<Pin>(`/api/pins/${pinId}/evaluation`, {method: 'DELETE'});
      upsertPin(pin);
      return pin;
    },
    [upsertPin],
  );

  const setFavorite = useCallback(async (pinId: number, favorited: boolean) => {
    await apiFetch<void>(`/api/pins/${pinId}/favorite`, {method: favorited ? 'PUT' : 'DELETE'});
  }, []);

  return {
    pins: data ?? [],
    isPending,
    error,
    upsertPin,
    applyFavorite,
    revalidate,
    visitPlace,
    setPinState,
    setPlanning,
    setEvaluation,
    clearEvaluation,
    setFavorite,
  };
}
