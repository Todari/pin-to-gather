import {Text} from '@pin-to-gather/ui';
import type {BoardSocketStatus} from '@/hooks/useBoardSocket';

const STATUS_LABEL: Record<BoardSocketStatus, string> = {
  connecting: '연결 중',
  connected: '연결됨',
  reconnecting: '재연결 중',
};

const STATUS_DOT_COLOR: Record<BoardSocketStatus, string> = {
  connecting: '#B2B1B6',
  connected: '#85B704',
  reconnecting: '#f2006d',
};

export interface ConnectionBadgeProps {
  status: BoardSocketStatus;
}

/** WS 연결 상태 배지 — 재연결 중일 때는 강조색으로 눈에 띄게 표시한다. */
export function ConnectionBadge({status}: ConnectionBadgeProps) {
  const emphasize = status === 'reconnecting';
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        background: emphasize ? 'rgba(242,0,109,0.1)' : 'rgba(0,0,0,0.05)',
      }}
    >
      <span
        style={{
          display: 'block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: STATUS_DOT_COLOR[status],
        }}
      />
      <Text textSize="caption" textColor={emphasize ? 'error' : 'darkGray'}>
        {STATUS_LABEL[status]}
      </Text>
    </div>
  );
}
