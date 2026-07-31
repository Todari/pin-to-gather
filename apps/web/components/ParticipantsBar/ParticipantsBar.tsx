import {PIN_COLORS} from '@pin-to-gather/ui';
import type {User} from '@pin-to-gather/protocol';

const {ink, mint} = PIN_COLORS;

export interface ParticipantsBarProps {
  self: User;
  /** 자신을 제외한 참여자 목록(presence 스토어). */
  participants: User[];
}

function initialOf(nickname: string): string {
  return nickname.trim().slice(0, 1) || '?';
}

function Avatar({user, isSelf}: {user: User; isSelf: boolean}) {
  return (
    <div
      title={isSelf ? `${user.nickname} (나)` : user.nickname}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 28,
        height: 28,
        marginLeft: -8,
        borderRadius: '50%',
        background: user.color,
        color: '#fff',
        fontSize: 12,
        fontWeight: 900,
        border: `2px solid ${ink}`,
        boxShadow: `2px 2px 0 ${ink}`,
      }}
    >
      {initialOf(user.nickname)}
    </div>
  );
}

/** 아바타 스택(색 원 + 닉네임 이니셜) — 자신을 맨 앞에, 그 뒤로 다른 참여자를 겹쳐 그린다. */
export function ParticipantsBar({self, participants}: ParticipantsBarProps) {
  return (
    <div style={{display: 'flex', alignItems: 'center', gap: 7}}>
      <div style={{display: 'flex', alignItems: 'center', paddingLeft: 8}}>
        <Avatar user={self} isSelf />
        {participants.map(user => (
          <Avatar key={user.id} user={user} isSelf={false} />
        ))}
      </div>
      <span
        style={{
          padding: '5px 8px',
          border: `2px solid ${ink}`,
          borderRadius: 4,
          background: mint,
          boxShadow: `2px 2px 0 ${ink}`,
          color: ink,
          fontSize: 10,
          fontWeight: 900,
          whiteSpace: 'nowrap',
        }}
      >
        {participants.length + 1}명 참여 중
      </span>
    </div>
  );
}
