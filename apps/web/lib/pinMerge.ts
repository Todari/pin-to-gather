import type {FavoriteChanged, Pin} from '@pin-to-gather/protocol';

/**
 * pin_upserted 브로드캐스트/REST 응답을 로컬 핀 목록에 병합한다.
 * 브로드캐스트에는 favoritedByMe가 없다(요청자 개념이 없어 서버가 생략) — 이 경우 기존 로컬 값을
 * 보존한다. REST 응답처럼 favoritedByMe가 명시된 값이면 그 값으로 치환한다(통째 치환 아님,
 * favoritedByMe만 예외).
 */
export function mergePinUpserted(pins: Pin[], incoming: Pin): Pin[] {
  const index = pins.findIndex(pin => pin.id === incoming.id);
  const previous = index >= 0 ? pins[index] : undefined;
  const merged: Pin = {...incoming, favoritedByMe: incoming.favoritedByMe ?? previous?.favoritedByMe};

  if (index < 0) return [...pins, merged];

  const next = pins.slice();
  next[index] = merged;
  return next;
}

/**
 * favorite_changed는 델타가 아닌 스냅샷이다 — favoriteCount는 항상 절대값으로 갱신한다.
 * favoritedByMe는 행위자가 나(selfId)일 때만 이벤트 값으로 갱신하고, 남의 행위면 로컬 값을
 * 그대로 둔다. 모르는 pinId(로컬에 없는 핀)는 무시한다.
 */
export function applyFavoriteChanged(pins: Pin[], event: FavoriteChanged, selfId: string | null): Pin[] {
  const index = pins.findIndex(pin => pin.id === event.pinId);
  if (index < 0) return pins;

  const existing = pins[index]!;
  const favoritedByMe = selfId !== null && event.userId === selfId ? event.favorited : existing.favoritedByMe;

  const next = pins.slice();
  next[index] = {...existing, favoriteCount: event.favoriteCount, favoritedByMe};
  return next;
}
