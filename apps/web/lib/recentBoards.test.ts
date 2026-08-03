import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
}

describe('recentBoards', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('저장된 것이 없으면 빈 배열을 반환한다', async () => {
    const {getRecentBoards} = await import('./recentBoards');
    expect(getRecentBoards()).toEqual([]);
  });

  it('addRecentBoard는 새 항목을 맨 앞에 저장한다', async () => {
    const {addRecentBoard, getRecentBoards} = await import('./recentBoards');

    addRecentBoard({uuid: 'a', title: '이천 여행'});
    const result = addRecentBoard({uuid: 'b', title: '제주 여행'});

    expect(result.map(b => b.uuid)).toEqual(['b', 'a']);
    expect(getRecentBoards().map(b => b.uuid)).toEqual(['b', 'a']);
    expect(result[0]!.visitedAt).toEqual(expect.any(String));
  });

  it('같은 uuid를 다시 방문하면 중복 없이 맨 앞으로 이동한다', async () => {
    const {addRecentBoard} = await import('./recentBoards');

    addRecentBoard({uuid: 'a', title: '이천 여행'});
    addRecentBoard({uuid: 'b', title: '제주 여행'});
    const result = addRecentBoard({uuid: 'a', title: '이천 여행(수정)'});

    expect(result.map(b => b.uuid)).toEqual(['a', 'b']);
    expect(result[0]!.title).toBe('이천 여행(수정)');
  });

  it('최대 5개까지만 유지하고 오래된 항목을 버린다', async () => {
    const {addRecentBoard} = await import('./recentBoards');

    let result = addRecentBoard({uuid: '1', title: 't1'});
    for (const uuid of ['2', '3', '4', '5', '6']) {
      result = addRecentBoard({uuid, title: `t${uuid}`});
    }

    expect(result).toHaveLength(5);
    expect(result.map(b => b.uuid)).toEqual(['6', '5', '4', '3', '2']);
  });

  it('손상된 값은 무시하고 빈 배열로 취급한다', async () => {
    storage.setItem('ptg.recentBoards', '{not-an-array}');
    const {getRecentBoards} = await import('./recentBoards');
    expect(getRecentBoards()).toEqual([]);
  });

  it('배열 항목 중 형식에 안 맞는 것은 걸러낸다', async () => {
    storage.setItem('ptg.recentBoards', JSON.stringify([{uuid: 'a', title: 't', visitedAt: 'x'}, {broken: true}]));
    const {getRecentBoards} = await import('./recentBoards');
    expect(getRecentBoards()).toEqual([{uuid: 'a', title: 't', visitedAt: 'x'}]);
  });
});
