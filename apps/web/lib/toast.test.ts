import {describe, expect, it, vi} from 'vitest';
import {showErrorToast, showToast, subscribeToToasts} from './toast';

describe('toast event bus', () => {
  it('구독자에게 토스트를 전달하고 해제 후에는 전달하지 않는다', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);

    showToast('저장했습니다');
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({message: '저장했습니다', tone: 'info'}));

    unsubscribe();
    showToast('해제 이후');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('Error 메시지를 오류 토스트로 변환하고 알 수 없는 값에는 fallback을 쓴다', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);

    showErrorToast(new Error('장소 검색에 실패했습니다'));
    showErrorToast(null, '다시 시도해주세요');

    expect(listener).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({message: '장소 검색에 실패했습니다', tone: 'error'}),
    );
    expect(listener).toHaveBeenNthCalledWith(2, expect.objectContaining({message: '다시 시도해주세요', tone: 'error'}));
    unsubscribe();
  });
});
