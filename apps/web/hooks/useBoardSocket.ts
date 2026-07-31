'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import type {
  Board,
  Bounds,
  ClientMessage,
  FavoriteChanged,
  LatLng,
  Pin,
  ServerMessage,
  User,
} from '@pin-to-gather/protocol';
import {
  TypeBoardUpdated,
  TypeCursor,
  TypeFavoriteChanged,
  TypePinUpserted,
  TypeSearchActivity,
  TypeUserJoined,
  TypeUserLeft,
  TypeViewport,
  TypeWelcome,
} from '@pin-to-gather/protocol';
import type {StoreApi} from 'zustand/vanilla';
import {config} from '@/lib/config';
import {ensureIdentity, readStoredIdentity} from '@/lib/identity';
import {throttle, type Throttled} from '@/lib/throttle';
import {createPresenceStore, type PresenceStore} from '@/stores/presence';

export type BoardSocketStatus = 'connecting' | 'connected' | 'reconnecting';

const WS_SUBPROTOCOL = 'pintogather.v1';
const WS_TOKEN_PREFIX = 'pintogather-token.';
const VIEWPORT_THROTTLE_MS = 250;
const CURSOR_THROTTLE_MS = 50;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;

export interface UseBoardSocketOptions {
  /** welcome 수신 훅. 두 번째 이후 welcome이면 재연결이므로 누락된 영속 상태를 재검증할 수 있다. */
  onWelcome?: (reconnected: boolean) => void;
  /** pin_upserted 브로드캐스트 훅 — Task 4가 usePins 캐시 갱신에 소비한다. */
  onPinUpserted?: (pin: Pin) => void;
  /** board_updated 브로드캐스트 훅 — 여행 날짜 같은 보드 설정을 실시간 반영한다. */
  onBoardUpdated?: (board: Board) => void;
  /** favorite_changed 브로드캐스트 훅 — Task 4가 usePins 캐시 갱신에 소비한다. */
  onFavoriteChanged?: (event: FavoriteChanged) => void;
}

export interface UseBoardSocketResult {
  status: BoardSocketStatus;
  /** 소켓 연결 성공(board_members 등록) 여부 — 핀 조작 UI 게이트에 쓴다. */
  isConnected: boolean;
  /** 로컬 사용자 identity. 첫 방문자는 소켓이 연결을 시도하며 부트스트랩하므로 잠시 null일 수 있다. */
  self: User | null;
  store: StoreApi<PresenceStore>;
  sendViewport: (bounds: Bounds, zoom: number) => void;
  sendCursor: (pos: LatLng) => void;
}

function sendMessage(ws: WebSocket | null, message: ClientMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(message));
}

function dispatchServerMessage(store: StoreApi<PresenceStore>, options: UseBoardSocketOptions, raw: string): boolean {
  let message: ServerMessage;
  try {
    message = JSON.parse(raw) as ServerMessage;
  } catch {
    return false;
  }

  const actions = store.getState();
  switch (message.type) {
    case TypeWelcome:
      actions.applyWelcome(message.self, message.participants);
      return true;
    case TypeUserJoined:
      actions.applyUserJoined(message.user);
      break;
    case TypeUserLeft:
      actions.applyUserLeft(message.userId);
      break;
    case TypeViewport:
      actions.applyViewport(message.userId, message.bounds, message.zoom);
      break;
    case TypeCursor:
      actions.applyCursor(message.userId, message.pos);
      break;
    case TypeSearchActivity:
      actions.applySearchActivity(message);
      break;
    case TypeBoardUpdated:
      options.onBoardUpdated?.(message.board);
      break;
    case TypePinUpserted:
      options.onPinUpserted?.(message.pin);
      break;
    case TypeFavoriteChanged:
      options.onFavoriteChanged?.(message);
      break;
    default:
      break;
  }
  return false;
}

/**
 * 보드 WS 연결을 관리한다: 서브프로토콜 인증(v1 + 토큰), 지수 백오프 재연결(1s→2s→...max 30s),
 * 서버 메시지를 presence 스토어에 반영, 지도 이벤트를 스로틀해 송신한다.
 */
export function useBoardSocket(boardUuid: string, options: UseBoardSocketOptions = {}): UseBoardSocketResult {
  const store = useMemo(() => createPresenceStore(), [boardUuid]);
  const [status, setStatus] = useState<BoardSocketStatus>('connecting');
  const [self, setSelf] = useState<User | null>(() => readStoredIdentity()?.user ?? null);

  const wsRef = useRef<WebSocket | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const sendViewportRef = useRef<Throttled<[Bounds, number]>>();
  if (!sendViewportRef.current) {
    sendViewportRef.current = throttle((bounds: Bounds, zoom: number) => {
      sendMessage(wsRef.current, {type: TypeViewport, bounds, zoom});
    }, VIEWPORT_THROTTLE_MS);
  }

  const sendCursorRef = useRef<Throttled<[LatLng]>>();
  if (!sendCursorRef.current) {
    sendCursorRef.current = throttle((pos: LatLng) => {
      sendMessage(wsRef.current, {type: TypeCursor, pos});
    }, CURSOR_THROTTLE_MS);
  }

  useEffect(() => {
    let unmounted = false;
    let attempt = 0;
    let hasWelcomed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function scheduleReconnect(): void {
      if (unmounted) return;
      setStatus('reconnecting');
      const delay = Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
      attempt += 1;
      reconnectTimer = setTimeout(connect, delay);
    }

    async function connect(): Promise<void> {
      try {
        const identity = await ensureIdentity();
        if (unmounted) return;
        setSelf(identity.user);

        const ws = new WebSocket(`${config.wsBaseUrl}/ws/boards/${boardUuid}`, [
          WS_SUBPROTOCOL,
          `${WS_TOKEN_PREFIX}${identity.token}`,
        ]);
        wsRef.current = ws;

        ws.onopen = () => {
          attempt = 0;
          setStatus('connected');
        };

        ws.onmessage = event => {
          const receivedWelcome = dispatchServerMessage(store, optionsRef.current, event.data as string);
          if (receivedWelcome) {
            optionsRef.current.onWelcome?.(hasWelcomed);
            hasWelcomed = true;
          }
        };

        ws.onerror = () => {
          ws.close();
        };

        ws.onclose = () => {
          if (wsRef.current === ws) wsRef.current = null;
          scheduleReconnect();
        };
      } catch {
        scheduleReconnect();
      }
    }

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      sendViewportRef.current?.cancel();
      sendCursorRef.current?.cancel();
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      }
    };
  }, [boardUuid, store]);

  return {
    status,
    isConnected: status === 'connected',
    self,
    store,
    sendViewport: sendViewportRef.current,
    sendCursor: sendCursorRef.current,
  };
}
