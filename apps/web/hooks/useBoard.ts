import {useCallback} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {Board, UpdateBoardScheduleRequest} from '@pin-to-gather/protocol';
import {apiFetch, ApiError} from '@/lib/api';

export function boardQueryKey(boardUuid: string) {
  return ['board', boardUuid] as const;
}

/** 보드 상세를 로드한다. 404(없는 보드)는 재시도하지 않는다. */
export function useBoard(boardUuid: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: boardQueryKey(boardUuid),
    queryFn: () => apiFetch<Board>(`/api/boards/${boardUuid}`),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 404) return false;
      return failureCount < 1;
    },
  });

  const upsertBoard = useCallback(
    (board: Board) => {
      queryClient.setQueryData(boardQueryKey(boardUuid), board);
    },
    [boardUuid, queryClient],
  );

  const updateSchedule = useCallback(
    async (schedule: UpdateBoardScheduleRequest) => {
      const board = await apiFetch<Board>(`/api/boards/${boardUuid}/schedule`, {
        method: 'PATCH',
        body: JSON.stringify(schedule),
      });
      upsertBoard(board);
      return board;
    },
    [boardUuid, upsertBoard],
  );

  const revalidate = useCallback(async () => {
    await queryClient.invalidateQueries({queryKey: boardQueryKey(boardUuid), exact: true, refetchType: 'active'});
  }, [boardUuid, queryClient]);

  return {...query, upsertBoard, updateSchedule, revalidate};
}
