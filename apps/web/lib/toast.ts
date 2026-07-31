export type ToastTone = 'error' | 'info';

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

type ToastListener = (toast: ToastMessage) => void;

const listeners = new Set<ToastListener>();
let nextToastId = 1;

export function subscribeToToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function showToast(message: string, tone: ToastTone = 'info'): number {
  const toast = {id: nextToastId++, message, tone};
  for (const listener of listeners) listener(toast);
  return toast.id;
}

export function showErrorToast(error: unknown, fallback = '요청을 처리하지 못했습니다'): number {
  const message = error instanceof Error && error.message.trim() ? error.message : fallback;
  return showToast(message, 'error');
}
