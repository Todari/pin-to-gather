'use client';

import {useEffect, useRef, useState} from 'react';
import {PIN_COLORS} from '@pin-to-gather/ui';
import {UI_LAYERS} from '@/lib/layers';
import {subscribeToToasts, type ToastMessage} from '@/lib/toast';

const {ink, white, orange, sky} = PIN_COLORS;
const TOAST_DURATION_MS = 4500;
const MAX_VISIBLE_TOASTS = 3;

export function ToastViewport() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = (id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) clearTimeout(timer);
    timersRef.current.delete(id);
    setToasts(current => current.filter(toast => toast.id !== id));
  };

  useEffect(() => {
    const timers = timersRef.current;
    const unsubscribe = subscribeToToasts(toast => {
      setToasts(current => [...current, toast].slice(-MAX_VISIBLE_TOASTS));
      timers.set(
        toast.id,
        setTimeout(() => {
          timers.delete(toast.id);
          setToasts(current => current.filter(item => item.id !== toast.id));
        }, TOAST_DURATION_MS),
      );
    });

    return () => {
      unsubscribe();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      style={{
        position: 'fixed',
        top: 84,
        right: 16,
        zIndex: UI_LAYERS.toast,
        display: 'grid',
        width: 'min(360px, calc(100vw - 32px))',
        gap: 10,
        pointerEvents: 'none',
      }}
    >
      {toasts.map(toast => (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          data-testid="toast"
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto 1fr auto',
            alignItems: 'center',
            gap: 10,
            padding: '11px 12px',
            border: `2px solid ${ink}`,
            borderRadius: 5,
            background: toast.tone === 'error' ? '#FFE1EC' : white,
            boxShadow: `5px 5px 0 ${ink}`,
            color: ink,
            pointerEvents: 'auto',
          }}
        >
          <span
            aria-hidden
            style={{
              display: 'grid',
              width: 26,
              height: 26,
              placeItems: 'center',
              border: `2px solid ${ink}`,
              borderRadius: 3,
              background: toast.tone === 'error' ? orange : sky,
              fontSize: 13,
              fontWeight: 950,
            }}
          >
            {toast.tone === 'error' ? '!' : 'i'}
          </span>
          <span style={{fontSize: 12, lineHeight: 1.45, fontWeight: 800}}>{toast.message}</span>
          <button
            type="button"
            aria-label="알림 닫기"
            onClick={() => dismiss(toast.id)}
            style={{
              display: 'grid',
              width: 26,
              height: 26,
              placeItems: 'center',
              border: 0,
              background: 'transparent',
              color: ink,
              cursor: 'pointer',
              fontSize: 18,
              fontWeight: 950,
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
