import {Text} from '@pin-to-gather/ui';
import type {User} from '@pin-to-gather/protocol';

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
        fontWeight: 700,
        border: isSelf ? '2px solid #18171B' : '2px solid #fff',
        boxShadow: '0 0 0 1px rgba(0,0,0,0.08)',
      }}
    >
      {initialOf(user.nickname)}
    </div>
  );
}

/** 아바타 스택(색 원 + 닉네임 이니셜) — 자신을 맨 앞에, 그 뒤로 다른 참여자를 겹쳐 그린다. */
export function ParticipantsBar({self, participants}: ParticipantsBarProps) {
  return (
    <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
      <div style={{display: 'flex', alignItems: 'center', paddingLeft: 8}}>
        <Avatar user={self} isSelf />
        {participants.map(user => (
          <Avatar key={user.id} user={user} isSelf={false} />
        ))}
      </div>
      <Text textSize="caption" textColor="darkGray">
        {participants.length + 1}명 참여 중
      </Text>
    </div>
  );
}
