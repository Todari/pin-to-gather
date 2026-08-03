import type {CreateUserResponse, User} from '@pin-to-gather/protocol';
import {config} from './config';
import {ApiError, parseErrorMessage} from './httpError';

const STORAGE_KEY = 'ptg.identity';

export interface Identity {
  user: User;
  token: string;
}

function hasLocalStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function isIdentity(value: unknown): value is Identity {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.token !== 'string' || !v.user || typeof v.user !== 'object') return false;
  const user = v.user as Record<string, unknown>;
  return typeof user.id === 'string' && typeof user.nickname === 'string' && typeof user.color === 'string';
}

export function readStoredIdentity(): Identity | null {
  if (!hasLocalStorage()) return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return isIdentity(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredIdentity(identity: Identity): void {
  if (!hasLocalStorage()) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
}

export function clearStoredIdentity(): void {
  if (!hasLocalStorage()) return;
  localStorage.removeItem(STORAGE_KEY);
}

export function getStoredToken(): string | null {
  return readStoredIdentity()?.token ?? null;
}

let pendingRegistration: Promise<Identity> | null = null;

/** POST /api/users로 새 게스트를 발급받아 저장한다. 동시 호출은 하나의 요청으로 합쳐진다. */
function registerIdentity(): Promise<Identity> {
  if (!pendingRegistration) {
    pendingRegistration = (async () => {
      try {
        const res = await fetch(`${config.apiBaseUrl}/api/users`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
        });
        if (!res.ok) {
          throw new ApiError(res.status, await parseErrorMessage(res, '사용자 정보를 발급받지 못했습니다'));
        }
        const body = (await res.json()) as CreateUserResponse;
        const identity: Identity = {user: body.user, token: body.token};
        writeStoredIdentity(identity);
        return identity;
      } finally {
        pendingRegistration = null;
      }
    })();
  }
  return pendingRegistration;
}

/** 저장된 identity가 없으면 새로 발급받는다. 있으면 그대로 반환한다(서버 검증 없음). */
export async function ensureIdentity(): Promise<Identity> {
  const existing = readStoredIdentity();
  if (existing) return existing;
  return registerIdentity();
}

/** 저장된 identity를 버리고 새로 발급받는다. api.ts가 401 응답을 받았을 때 호출한다. */
export async function reissueIdentity(): Promise<Identity> {
  clearStoredIdentity();
  return registerIdentity();
}
