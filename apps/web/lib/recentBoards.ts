const STORAGE_KEY = 'ptg.recentBoards';
const MAX_ENTRIES = 5;

export interface RecentBoard {
  uuid: string;
  title: string;
  visitedAt: string;
}

function hasLocalStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function isRecentBoard(value: unknown): value is RecentBoard {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.uuid === 'string' && typeof v.title === 'string' && typeof v.visitedAt === 'string';
}

export function getRecentBoards(): RecentBoard[] {
  if (!hasLocalStorage()) return [];
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecentBoard);
  } catch {
    return [];
  }
}

function writeRecentBoards(boards: RecentBoard[]): void {
  if (!hasLocalStorage()) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(boards));
}

/** 방문한 보드를 최근 목록 맨 앞에 기록한다(중복 uuid는 갱신 후 앞으로 이동, 최대 5개). */
export function addRecentBoard(entry: {uuid: string; title: string}): RecentBoard[] {
  const rest = getRecentBoards().filter(board => board.uuid !== entry.uuid);
  const next = [{...entry, visitedAt: new Date().toISOString()}, ...rest].slice(0, MAX_ENTRIES);
  writeRecentBoards(next);
  return next;
}
