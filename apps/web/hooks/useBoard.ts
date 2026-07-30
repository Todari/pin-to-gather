import {useQuery} from '@tanstack/react-query';
import type {Board} from '@pin-to-gather/protocol';
import {apiFetch, ApiError} from '@/lib/api';

export function boardQueryKey(boardUuid: string) {
  return ['board', boardUuid] as const;
}

/** 보드 상세를 로드한다. 404(없는 보드)는 재시도하지 않는다. */
export function useBoard(boardUuid: string) {
  return useQuery({
    queryKey: boardQueryKey(boardUuid),
    queryFn: () => apiFetch<Board>(`/api/boards/${boardUuid}`),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 404) return false;
      return failureCount < 1;
    },
  });
}
