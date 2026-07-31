import {PIN_COLORS} from '@pin-to-gather/ui';
import type {BoardSocketStatus} from '@/hooks/useBoardSocket';

const {ink, mint, orange, butter} = PIN_COLORS;

const STATUS_LABEL: Record<BoardSocketStatus, string> = {
  connecting: '연결 중',
  connected: '연결됨',
  reconnecting: '재연결 중',
};

const STATUS_DOT_COLOR: Record<BoardSocketStatus, string> = {
  connecting: butter,
  connected: mint,
  reconnecting: orange,
};

export interface ConnectionBadgeProps {
  status: BoardSocketStatus;
}

/** WS 연결 상태 배지 — 재연결 중일 때는 강조색으로 눈에 띄게 표시한다. */
export function ConnectionBadge({status}: ConnectionBadgeProps) {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '5px 8px',
        border: `2px solid ${ink}`,
        borderRadius: 4,
        background: STATUS_DOT_COLOR[status],
        boxShadow: `2px 2px 0 ${ink}`,
        color: ink,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          display: 'block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          border: `2px solid ${ink}`,
          background: status === 'connected' ? ink : '#FFFFFF',
        }}
      />
      <span style={{fontSize: 10, fontWeight: 900}}>{STATUS_LABEL[status]}</span>
    </div>
  );
}
