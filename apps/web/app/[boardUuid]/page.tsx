'use client';

import {useParams} from 'next/navigation';
import Link from 'next/link';
import {Container, VStack, Text, Button} from '@pin-to-gather/ui';
import {ApiError} from '@/lib/api';
import {useBoard} from '@/hooks/useBoard';

export default function BoardPage() {
  const boardUuid = useParams().boardUuid as string;
  const {data: board, error, isPending} = useBoard(boardUuid);

  if (isPending) {
    return (
      <Container center p="80px 16px">
        <Text textColor="darkGray">불러오는 중...</Text>
      </Container>
    );
  }

  if (error) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <Container center p="80px 16px">
        <VStack gap={16} align="center">
          <Text textSize="title">{notFound ? '보드를 찾을 수 없어요' : '보드를 불러오지 못했어요'}</Text>
          <Text textColor="darkGray">{error.message}</Text>
          <Link href="/">
            <Button variants="secondary">홈으로 돌아가기</Button>
          </Link>
        </VStack>
      </Container>
    );
  }

  return (
    <Container p="24px 16px">
      <VStack gap={16}>
        <Text textSize="title">{board.title}</Text>
        {/* TODO: Task 2에서 네이버 지도가 이 자리를 채운다 */}
        <div style={{width: '100%', height: '70vh', background: '#F1F0F5', borderRadius: 12}} />
      </VStack>
    </Container>
  );
}
