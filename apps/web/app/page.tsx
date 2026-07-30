'use client';

import {useEffect, useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {useMutation} from '@tanstack/react-query';
import {Container, Input, VStack, HStack, Button, Text} from '@pin-to-gather/ui';
import type {Board, CreateBoardRequest} from '@pin-to-gather/protocol';
import {apiFetch} from '@/lib/api';
import {addRecentBoard, getRecentBoards, type RecentBoard} from '@/lib/recentBoards';

export default function HomePage() {
  const router = useRouter();
  const [boardTitle, setBoardTitle] = useState('');
  // `/`는 정적 프리렌더라 서버 HTML은 항상 빈 목록이다. localStorage는 클라이언트에만
  // 있으므로 초기 상태를 서버와 동일하게 []로 두고, 마운트 후 채워 하이드레이션 불일치를 피한다.
  const [recentBoards, setRecentBoards] = useState<RecentBoard[]>([]);

  useEffect(() => {
    setRecentBoards(getRecentBoards());
  }, []);

  const {
    mutate: createBoard,
    isPending,
    error,
  } = useMutation({
    mutationFn: (title: string) =>
      apiFetch<Board>('/api/boards', {
        method: 'POST',
        body: JSON.stringify({title} satisfies CreateBoardRequest),
      }),
    onSuccess: board => {
      addRecentBoard({uuid: board.id, title: board.title});
      router.push(`/${board.id}`);
    },
  });

  const handleBoardTitleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setBoardTitle(event.target.value);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = boardTitle.trim();
    if (!trimmed) return;
    createBoard(trimmed);
  };

  return (
    <Container maxW={480} p="48px 16px">
      <VStack gap={40}>
        <form onSubmit={handleSubmit}>
          <VStack gap={16}>
            <Input
              inputSize="lg"
              labelText="지도 이름"
              placeholder="예) 이천 여행"
              value={boardTitle}
              onChange={handleBoardTitleChange}
            />
            {error ? <Text textColor="error">{error.message}</Text> : null}
            <Button variants="primary" display="full" buttonSize="lg" type="submit" isLoading={isPending}>
              지도 생성하기
            </Button>
          </VStack>
        </form>

        {recentBoards.length > 0 ? (
          <VStack gap={12}>
            <Text textSize="bodyBold">최근 방문한 지도</Text>
            <VStack gap={8}>
              {recentBoards.map(board => (
                <Link key={board.uuid} href={`/${board.uuid}`}>
                  <HStack gap={8} justify="space-between">
                    <Text>{board.title}</Text>
                  </HStack>
                </Link>
              ))}
            </VStack>
          </VStack>
        ) : null}
      </VStack>
    </Container>
  );
}
