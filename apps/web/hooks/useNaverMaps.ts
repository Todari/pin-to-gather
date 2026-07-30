'use client';

import {useEffect, useState} from 'react';
import {config} from '@/lib/config';
import {loadNaverMapsScript} from '@/lib/naverMapsLoader';

export type NaverMapsLoadStatus = 'missing-key' | 'loading' | 'ready' | 'error';

export interface UseNaverMapsResult {
  status: NaverMapsLoadStatus;
  errorMessage?: string;
}

/** 네이버 지도 스크립트를 로드하고 상태를 반환한다. ncpKeyId 미설정 시 주입을 시도하지 않는다. */
export function useNaverMaps(): UseNaverMapsResult {
  const [status, setStatus] = useState<NaverMapsLoadStatus>(config.ncpKeyId ? 'loading' : 'missing-key');
  const [errorMessage, setErrorMessage] = useState<string>();

  useEffect(() => {
    if (!config.ncpKeyId) {
      setStatus('missing-key');
      return;
    }

    let cancelled = false;
    setStatus('loading');

    loadNaverMapsScript(config.ncpKeyId)
      .then(() => {
        if (!cancelled) setStatus('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setErrorMessage(error instanceof Error ? error.message : '네이버 지도 스크립트를 불러오지 못했습니다');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return {status, errorMessage};
}
