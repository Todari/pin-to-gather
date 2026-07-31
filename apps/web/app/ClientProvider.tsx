'use client';
import {DesignProvider} from '@pin-to-gather/ui';
import {MutationCache, QueryCache, QueryClientProvider, QueryClient} from '@tanstack/react-query';
import {useState} from 'react';
import {ToastViewport} from '@/components/ToastViewport/ToastViewport';
import {ApiError} from '@/lib/httpError';
import {showErrorToast} from '@/lib/toast';

export default function ClientProvider({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [client] = useState(
    new QueryClient({
      queryCache: new QueryCache({
        onError: error => {
          if (error instanceof ApiError && error.status === 404) return;
          showErrorToast(error);
        },
      }),
      mutationCache: new MutationCache({
        onError: error => showErrorToast(error),
      }),
      defaultOptions: {
        queries: {
          refetchOnWindowFocus: false, // 윈도우가 다시 포커스되었을때 데이터를 refetch
          refetchOnMount: false, // 데이터가 stale 상태이면 컴포넌트가 마운트될 때 refetch
          retry: 1, // API 요청 실패시 재시도 하는 옵션 (설정값 만큼 재시도)
        },
      },
    }),
  );

  return (
    <QueryClientProvider client={client}>
      <DesignProvider injectGlobalStyles={false}>
        {children}
        <ToastViewport />
      </DesignProvider>
    </QueryClientProvider>
  );
}
