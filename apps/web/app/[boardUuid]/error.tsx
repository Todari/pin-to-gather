'use client';

import {useEffect} from 'react';
import Link from 'next/link';
import {PIN_COLORS} from '@pin-to-gather/ui';

const {ink, canvas, cobalt, orange, white} = PIN_COLORS;

export default function BoardError({error, reset}: {error: Error & {digest?: string}; reset: () => void}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main
      style={{
        display: 'grid',
        minHeight: '100vh',
        placeItems: 'center',
        padding: 20,
        background: canvas,
      }}
    >
      <section
        style={{
          width: 'min(100%, 520px)',
          border: `3px solid ${ink}`,
          background: white,
          boxShadow: `8px 8px 0 ${ink}`,
        }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderBottom: `3px solid ${ink}`,
            background: cobalt,
            color: white,
            fontFamily: 'var(--font-geist-mono)',
            fontSize: 11,
            fontWeight: 900,
            letterSpacing: '0.09em',
          }}
        >
          CONNECTION INTERRUPTED
        </div>
        <div style={{padding: '28px 24px'}}>
          <h1 style={{margin: '0 0 12px', fontSize: 28, letterSpacing: '-0.04em'}}>
            보드 화면을 불러오지 못했어요
          </h1>
          <p style={{margin: '0 0 24px', lineHeight: 1.6}}>
            일시적인 지도 또는 네트워크 오류일 수 있어요. 다시 시도해도 계속되면 홈에서 보드를 다시
            열어주세요.
          </p>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 10}}>
            <button
              type="button"
              onClick={reset}
              style={{
                minHeight: 44,
                padding: '0 18px',
                border: `2px solid ${ink}`,
                background: orange,
                boxShadow: `3px 3px 0 ${ink}`,
                color: ink,
                fontWeight: 900,
                cursor: 'pointer',
              }}
            >
              다시 시도
            </button>
            <Link
              href="/"
              style={{
                display: 'inline-grid',
                minHeight: 40,
                placeItems: 'center',
                padding: '0 18px',
                border: `2px solid ${ink}`,
                color: ink,
                fontWeight: 900,
                textDecoration: 'none',
              }}
            >
              홈으로
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
