'use client';

import {useState} from 'react';
import {useParams} from 'next/navigation';
import Link from 'next/link';
import {Box, Container, VStack, Text, Button} from '@pin-to-gather/ui';
import {useStore} from 'zustand/react';
import {ApiError} from '@/lib/api';
import {useBoard} from '@/hooks/useBoard';
import {useNaverMaps} from '@/hooks/useNaverMaps';
import {useBoardSocket} from '@/hooks/useBoardSocket';
import {NaverMap} from '@/components/NaverMap';
import {PresenceLayer} from '@/components/PresenceLayer';
import {ParticipantsBar} from '@/components/ParticipantsBar';
import {ConnectionBadge} from '@/components/ConnectionBadge';

export default function BoardPage() {
  const boardUuid = useParams().boardUuid as string;
  const {data: board, error, isPending} = useBoard(boardUuid);
  const naverMaps = useNaverMaps();
  const [map, setMap] = useState<naver.maps.Map | null>(null);
  const {status: socketStatus, self, store: presenceStore, sendViewport, sendCursor} = useBoardSocket(boardUuid);
  // Record 참조 자체만 구독한다 — Object.values는 렌더 시점에 계산해 불필요한 리렌더(예: 남의 커서 이동마다)를 피한다.
  const participantsById = useStore(presenceStore, state => state.participants);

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
      <Box
        fixed
        w="100%"
        z={10}
        p="16px 20px"
        bg="rgba(255,255,255,0.92)"
        style={{top: 0, left: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12}}
      >
        <Text textSize="bodyBold">{board.title}</Text>
        <div style={{display: 'flex', alignItems: 'center', gap: 12}}>
          {self ? <ParticipantsBar self={self} participants={Object.values(participantsById)} /> : null}
          <ConnectionBadge status={socketStatus} />
        </div>
      </Box>
      <NaverMap onReady={setMap} onBoundsChanged={sendViewport} onMouseMove={sendCursor} />
      <PresenceLayer map={map} store={presenceStore} />
    </div>
  );
}
