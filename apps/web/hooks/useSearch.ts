'use client';

import {useCallback, useState} from 'react';
import type {Place} from '@pin-to-gather/protocol';
import {apiFetch, ApiError} from '@/lib/api';
import {showErrorToast} from '@/lib/toast';

export type SearchStatus = 'idle' | 'loading' | 'error';

export interface UseSearchResult {
  query: string;
  setQuery: (value: string) => void;
  results: Place[];
  status: SearchStatus;
  errorMessage: string | null;
  search: (query: string) => Promise<void>;
}

/** 서버가 이미 최대 5건으로 제한하지만, 클라이언트도 방어적으로 자른다. */
const MAX_RESULTS = 5;

/** 보드 내 장소 검색 실행과 결과 상태를 관리한다. */
export function useSearch(boardUuid: string): UseSearchResult {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const search = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return;

      setStatus('loading');
      setErrorMessage(null);
      try {
        const res = await apiFetch<{items: Place[]}>(
          `/api/boards/${boardUuid}/search?q=${encodeURIComponent(trimmed)}`,
        );
        setResults(res.items.slice(0, MAX_RESULTS));
        setStatus('idle');
      } catch (err) {
        setResults([]);
        setStatus('error');
        const message = err instanceof ApiError ? err.message : '검색에 실패했습니다';
        setErrorMessage(message);
        showErrorToast(err, message);
      }
    },
    [boardUuid],
  );

  return {query, setQuery, results, status, errorMessage, search};
}
