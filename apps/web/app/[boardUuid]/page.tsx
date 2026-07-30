'use client';

import {useParams} from 'next/navigation';
import Link from 'next/link';
import {Box, Container, VStack, Text, Button} from '@pin-to-gather/ui';
import {ApiError} from '@/lib/api';
import {useBoard} from '@/hooks/useBoard';
import {useNaverMaps} from '@/hooks/useNaverMaps';
import {NaverMap} from '@/components/NaverMap';

export default function BoardPage() {
  const boardUuid = useParams().boardUuid as string;
  const {data: board, error, isPending} = useBoard(boardUuid);
  const naverMaps = useNaverMaps();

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

  if (naverMaps.status === 'missing-key') {
    return (
      <Container center p="80px 16px">
        <VStack gap={16} align="center">
          <Text textSize="title">지도 키가 설정되지 않았습니다</Text>
          <Text textColor="darkGray">NEXT_PUBLIC_NCP_KEY_ID 환경 변수를 설정해주세요</Text>
        </VStack>
      </Container>
    );
  }

  if (naverMaps.status === 'error') {
    return (
      <Container center p="80px 16px">
        <VStack gap={16} align="center">
          <Text textSize="title">지도를 불러오지 못했습니다</Text>
          <Text textColor="darkGray">{naverMaps.errorMessage ?? '잠시 후 다시 시도해주세요'}</Text>
        </VStack>
      </Container>
    );
  }

  if (naverMaps.status === 'loading') {
    return (
      <Container center p="80px 16px">
        <Text textColor="darkGray">지도를 불러오는 중...</Text>
      </Container>
    );
  }

  return (
    <div style={{position: 'relative', width: '100vw', height: '100vh'}}>
      <Box fixed w="100%" z={10} p="16px 20px" bg="rgba(255,255,255,0.92)" style={{top: 0, left: 0}}>
        <Text textSize="bodyBold">{board.title}</Text>
      </Box>
      <NaverMap />
    </div>
  );
}
