export * from './generated';

import type {
  CursorIn,
  CursorOut,
  BoardUpdated,
  FavoriteChanged,
  PinUpserted,
  SearchActivity,
  UserJoined,
  UserLeft,
  ViewportIn,
  ViewportOut,
  Welcome,
} from './generated';

/** 클라이언트가 서버로 보내는 모든 메시지 (Plan 2에서 확장) */
export type ClientMessage = ViewportIn | CursorIn;

/** 서버가 클라이언트로 보내는 모든 메시지 (Plan 2에서 확장) */
export type ServerMessage =
  | Welcome
  | UserJoined
  | UserLeft
  | ViewportOut
  | CursorOut
  | BoardUpdated
  | SearchActivity
  | PinUpserted
  | FavoriteChanged;
