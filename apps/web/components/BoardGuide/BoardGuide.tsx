'use client';

import {PIN_COLORS} from '@pin-to-gather/ui';
import {UI_LAYERS} from '@/lib/layers';

const {ink, cobalt, mint, orange, butter, sky, white} = PIN_COLORS;

const STEPS = [
  {
    number: '1',
    title: '장소를 검색해요',
    description: '맛집·카페·관광지를 찾고 결과를 눌러 정보를 확인해요.',
    color: sky,
  },
  {
    number: '2',
    title: '여행 후보에 담아요',
    description: '상세 화면에서 후보에 추가하면 모두의 장소 보드에 모여요.',
    color: butter,
  },
  {
    number: '3',
    title: '함께 정리해요',
    description: '갈 곳·유력 후보로 나누고 각자 의견과 메모를 남겨요.',
    color: mint,
  },
  {
    number: '4',
    title: '날짜에 넣고 여행해요',
    description: '일정에서 날짜·순서를 정하고 당일에는 다음 장소와 방문 완료를 확인해요.',
    color: orange,
  },
] as const;

export interface BoardGuideProps {
  onClose: () => void;
}

export function BoardGuide({onClose}: BoardGuideProps) {
  return (
    <>
      <button
        type="button"
        className="board-guide-backdrop"
        aria-label="사용법 닫기"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: UI_LAYERS.guideBackdrop,
          border: 0,
          background: 'rgba(19, 34, 29, 0.34)',
          cursor: 'default',
        }}
      />
      <section
        className="board-guide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="board-guide-title"
        data-testid="board-guide"
        style={{
          position: 'fixed',
          top: 92,
          left: '50%',
          zIndex: UI_LAYERS.guide,
          width: 'min(470px, calc(100vw - 32px))',
          padding: 14,
          border: `2px solid ${ink}`,
          borderRadius: 8,
          background: white,
          boxShadow: `7px 7px 0 ${ink}`,
          transform: 'translateX(-50%)',
        }}
      >
        <div style={{display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12}}>
          <div>
            <span
              style={{
                display: 'block',
                marginBottom: 3,
                color: cobalt,
                fontFamily: 'var(--font-geist-mono)',
                fontSize: 9,
                fontWeight: 900,
                letterSpacing: '0.09em',
              }}
            >
              QUICK START
            </span>
            <strong id="board-guide-title" style={{fontSize: 16, fontWeight: 950, letterSpacing: '-0.035em'}}>
              친구들과 여행 지도 만드는 법
            </strong>
          </div>
          <button
            type="button"
            aria-label="사용법 닫기"
            onClick={onClose}
            style={{
              display: 'grid',
              width: 29,
              height: 29,
              flex: '0 0 auto',
              placeItems: 'center',
              border: `2px solid ${ink}`,
              borderRadius: 3,
              background: orange,
              boxShadow: `2px 2px 0 ${ink}`,
              color: ink,
              cursor: 'pointer',
              fontSize: 17,
              fontWeight: 950,
            }}
          >
            ×
          </button>
        </div>

        <ol
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
            margin: '13px 0 0',
            padding: 0,
          }}
        >
          {STEPS.map(step => (
            <li
              key={step.number}
              style={{
                minWidth: 0,
                padding: 10,
                border: `2px solid ${ink}`,
                borderRadius: 5,
                background: step.color,
              }}
            >
              <span
                aria-hidden
                style={{
                  display: 'grid',
                  width: 23,
                  height: 23,
                  marginBottom: 8,
                  placeItems: 'center',
                  border: `2px solid ${ink}`,
                  borderRadius: '50%',
                  background: white,
                  fontFamily: 'var(--font-geist-mono)',
                  fontSize: 10,
                  fontWeight: 950,
                }}
              >
                {step.number}
              </span>
              <strong style={{display: 'block', marginBottom: 5, fontSize: 11, fontWeight: 950}}>{step.title}</strong>
              <span style={{display: 'block', fontSize: 9, fontWeight: 750, lineHeight: 1.5}}>{step.description}</span>
            </li>
          ))}
        </ol>

        <style>{`
          @media (max-width: 520px) {
            .board-guide {
              top: 82px !important;
              width: calc(100vw - 16px) !important;
              padding: 12px !important;
            }

            .board-guide ol {
              grid-template-columns: 1fr !important;
            }

            .board-guide li {
              display: grid !important;
              grid-template-columns: 28px 1fr !important;
              column-gap: 8px !important;
            }

            .board-guide li > span:first-child {
              grid-row: 1 / span 2 !important;
              margin-bottom: 0 !important;
            }
          }
        `}</style>
      </section>
    </>
  );
}
