'use client';

import {useEffect, useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {useMutation} from '@tanstack/react-query';
import {Button, Input, PIN_COLORS} from '@pin-to-gather/ui';
import type {Board, CreateBoardRequest} from '@pin-to-gather/protocol';
import {apiFetch} from '@/lib/api';
import {addRecentBoard, getRecentBoards, type RecentBoard} from '@/lib/recentBoards';

const {ink, canvas, cobalt, mint, orange, butter, sky, white} = PIN_COLORS;

const FEATURES = [
  {
    number: '01',
    title: '후보를 함께 모아요',
    description: '각자 찾은 맛집과 관광지를 한 지도에 담고 네이버 지도에서 사진과 리뷰를 확인해요.',
    color: mint,
  },
  {
    number: '02',
    title: '갈 곳을 같이 정해요',
    description: '갈 곳·유력 후보로 나누고 각자의 의견과 메모를 보며 여러 장소를 함께 골라요.',
    color: butter,
  },
  {
    number: '03',
    title: '여행 당일까지 이어져요',
    description: '날짜별 동선을 짜고 여행 중에는 다음 장소·길찾기·방문 완료를 한 화면에서 확인해요.',
    color: sky,
  },
] as const;

export default function HomePage() {
  const router = useRouter();
  const [boardTitle, setBoardTitle] = useState('');
  // `/`는 정적 프리렌더라 서버 HTML은 항상 빈 목록이다. localStorage는 클라이언트에만
  // 있으므로 초기 상태를 서버와 동일하게 []로 두고, 마운트 후 채워 하이드레이션 불일치를 피한다.
  const [recentBoards, setRecentBoards] = useState<RecentBoard[]>([]);

  useEffect(() => {
    setRecentBoards(getRecentBoards());
  }, []);

  const {
    mutate: createBoard,
    isPending,
    error,
  } = useMutation({
    mutationFn: (title: string) =>
      apiFetch<Board>('/api/boards', {
        method: 'POST',
        body: JSON.stringify({title} satisfies CreateBoardRequest),
      }),
    onSuccess: board => {
      addRecentBoard({uuid: board.id, title: board.title});
      router.push(`/${board.id}`);
    },
  });

  const handleBoardTitleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setBoardTitle(event.target.value);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = boardTitle.trim();
    if (!trimmed) return;
    createBoard(trimmed);
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: 'clamp(16px, 3vw, 40px) 14px 72px',
        overflow: 'hidden',
        backgroundColor: canvas,
        backgroundImage: `
          linear-gradient(rgba(19, 34, 29, 0.09) 1px, transparent 1px),
          linear-gradient(90deg, rgba(19, 34, 29, 0.09) 1px, transparent 1px)
        `,
        backgroundSize: '32px 32px',
      }}
    >
      <div style={{width: '100%', maxWidth: 1120, margin: '0 auto'}}>
        <section
          style={{
            overflow: 'hidden',
            border: `3px solid ${ink}`,
            background: white,
            boxShadow: `8px 8px 0 ${ink}`,
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 14,
              padding: '14px clamp(16px, 3vw, 28px)',
              borderBottom: `3px solid ${ink}`,
            }}
          >
            <Link
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 11,
                color: ink,
                textDecoration: 'none',
                fontSize: 17,
                fontWeight: 950,
                letterSpacing: '-0.04em',
              }}
            >
              <span
                aria-hidden
                style={{
                  position: 'relative',
                  display: 'grid',
                  width: 38,
                  height: 38,
                  placeItems: 'center',
                  border: `2px solid ${ink}`,
                  background: cobalt,
                  boxShadow: `3px 3px 0 ${ink}`,
                }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    border: `3px solid ${white}`,
                    borderRadius: '50%',
                  }}
                />
              </span>
              PIN TO GATHER
            </Link>
            <div
              style={{
                display: 'flex',
                gap: 14,
                fontFamily: 'var(--font-geist-mono)',
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: '0.08em',
              }}
            >
              <span>LIVE / 24H</span>
              <span>NO ACCOUNT</span>
            </div>
          </header>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))',
              gap: 3,
              background: ink,
            }}
          >
            <div
              className="home-hero-copy"
              style={{
                position: 'relative',
                display: 'flex',
                minHeight: 440,
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: 'clamp(28px, 6vw, 68px)',
                background: canvas,
              }}
            >
              <div>
                <p
                  style={{
                    margin: '0 0 24px',
                    color: cobalt,
                    fontFamily: 'var(--font-geist-mono)',
                    fontSize: 11,
                    fontWeight: 900,
                    letterSpacing: '0.1em',
                  }}
                >
                  PLAN TOGETHER / TRAVEL LIVE
                </p>
                <h1
                  style={{
                    margin: 0,
                    maxWidth: 600,
                    fontSize: 'clamp(3.1rem, 7vw, 6.5rem)',
                    lineHeight: 0.96,
                    letterSpacing: '-0.075em',
                    fontWeight: 950,
                  }}
                >
                  같이 모으고
                  <br />
                  <span
                    style={{
                      backgroundImage: `linear-gradient(transparent 66%, ${orange} 0)`,
                      backgroundRepeat: 'no-repeat',
                    }}
                  >
                    여러 곳을 골라요.
                  </span>
                </h1>
                <a
                  href="#create-board"
                  className="home-mobile-cta"
                  style={{
                    display: 'none',
                    width: 'fit-content',
                    marginTop: 24,
                    padding: '13px 16px',
                    border: `2px solid ${ink}`,
                    borderRadius: 5,
                    background: cobalt,
                    boxShadow: `4px 4px 0 ${ink}`,
                    color: white,
                    fontSize: 14,
                    fontWeight: 950,
                    textDecoration: 'none',
                  }}
                >
                  지금 여행 지도 만들기 ↓
                </a>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '42px 1fr',
                  alignItems: 'start',
                  gap: 13,
                  maxWidth: 560,
                  marginTop: 40,
                }}
              >
                <span
                  aria-hidden
                  style={{
                    display: 'grid',
                    width: 40,
                    height: 40,
                    placeItems: 'center',
                    border: `2px solid ${ink}`,
                    borderRadius: '50% 50% 50% 5px',
                    background: orange,
                    color: white,
                    fontWeight: 950,
                  }}
                >
                  +
                </span>
                <p style={{margin: 0, fontSize: 'clamp(0.98rem, 2vw, 1.14rem)', lineHeight: 1.65, fontWeight: 650}}>
                  맛집, 관광지, 카페 후보를 한 지도에 모으고 함께 갈 곳을 정해요. 여행 중에는 장소를 눌러 네이버 지도
                  정보와 길찾기를 바로 확인할 수 있어요.
                </p>
              </div>
            </div>

            <form
              id="create-board"
              onSubmit={handleSubmit}
              style={{
                display: 'flex',
                minHeight: 440,
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 36,
                padding: 'clamp(28px, 5vw, 52px)',
                background: butter,
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    paddingBottom: 14,
                    borderBottom: `2px solid ${ink}`,
                    fontFamily: 'var(--font-geist-mono)',
                    fontSize: 11,
                    fontWeight: 900,
                  }}
                >
                  <span>START POINT</span>
                  <span>BOARD / NEW</span>
                </div>
                <h2
                  style={{
                    margin: '30px 0 12px',
                    fontSize: 'clamp(1.8rem, 4vw, 2.8rem)',
                    lineHeight: 1.08,
                    letterSpacing: '-0.055em',
                    fontWeight: 950,
                  }}
                >
                  우리 여행 지도에
                  <br />첫 이름을 붙여주세요.
                </h2>
                <p style={{margin: 0, lineHeight: 1.55, fontSize: 14, fontWeight: 650}}>
                  지도를 만든 뒤 링크만 공유하면 친구들과 바로 장소를 모을 수 있어요.
                </p>
              </div>

              <div style={{display: 'flex', flexDirection: 'column', gap: 18}}>
                <Input
                  inputSize="lg"
                  labelText="지도 이름"
                  placeholder="예) 제주도 2박 3일"
                  value={boardTitle}
                  onChange={handleBoardTitleChange}
                />
                {error ? (
                  <p
                    role="alert"
                    style={{
                      margin: 0,
                      padding: '10px 12px',
                      border: `2px solid ${ink}`,
                      background: white,
                      color: '#8A003E',
                      fontSize: 13,
                      fontWeight: 800,
                    }}
                  >
                    {error.message}
                  </p>
                ) : null}
                <Button
                  variants="primary"
                  display="full"
                  buttonSize="lg"
                  type="submit"
                  aria-label="지도 생성하기"
                  isLoading={isPending}
                >
                  여행 지도 만들기 →
                </Button>
              </div>
            </form>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 2,
              borderTop: `3px solid ${ink}`,
              background: ink,
            }}
          >
            {FEATURES.map(feature => (
              <article
                key={feature.number}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '44px 1fr',
                  gap: 13,
                  padding: '22px clamp(16px, 3vw, 26px)',
                  background: feature.color,
                }}
              >
                <strong
                  style={{
                    fontFamily: 'var(--font-geist-mono)',
                    fontSize: 13,
                    fontWeight: 900,
                  }}
                >
                  {feature.number}
                </strong>
                <div>
                  <h3 style={{margin: '0 0 7px', fontSize: 16, fontWeight: 900}}>{feature.title}</h3>
                  <p style={{margin: 0, fontSize: 12, lineHeight: 1.55, fontWeight: 600}}>{feature.description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section style={{marginTop: 'clamp(64px, 9vw, 104px)'}}>
          <div
            style={{
              display: 'flex',
              alignItems: 'end',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 14,
              marginBottom: 18,
            }}
          >
            <div>
              <p
                style={{
                  margin: '0 0 7px',
                  color: cobalt,
                  fontFamily: 'var(--font-geist-mono)',
                  fontSize: 11,
                  fontWeight: 900,
                }}
              >
                RECENT TRIPS
              </p>
              <h2 style={{margin: 0, fontSize: 'clamp(1.7rem, 4vw, 2.5rem)', letterSpacing: '-0.05em'}}>최근 지도</h2>
            </div>
            <span style={{fontSize: 12, fontWeight: 800}}>이 브라우저에 최대 5개를 기억해요.</span>
          </div>

          {recentBoards.length > 0 ? (
            <div
              style={{
                display: 'grid',
                border: `3px solid ${ink}`,
                background: white,
                boxShadow: `6px 6px 0 ${ink}`,
              }}
            >
              {recentBoards.map((board, index) => (
                <Link
                  key={board.uuid}
                  href={`/${board.uuid}`}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '52px 1fr auto',
                    alignItems: 'center',
                    gap: 14,
                    padding: '17px 18px',
                    borderTop: index === 0 ? 'none' : `2px solid ${ink}`,
                    background: index % 2 === 0 ? white : canvas,
                    color: ink,
                    textDecoration: 'none',
                  }}
                >
                  <strong style={{fontFamily: 'var(--font-geist-mono)', color: cobalt}}>
                    {String(index + 1).padStart(2, '0')}
                  </strong>
                  <strong style={{fontSize: 17}}>{board.title}</strong>
                  <span style={{fontSize: 20}}>→</span>
                </Link>
              ))}
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                minHeight: 128,
                placeItems: 'center',
                padding: 22,
                border: `3px solid ${ink}`,
                background: white,
                boxShadow: `6px 6px 0 ${ink}`,
                textAlign: 'center',
                fontSize: 14,
                fontWeight: 750,
              }}
            >
              아직 만든 여행 지도가 없어요. 첫 지도를 열면 여기에서 다시 만날 수 있어요.
            </div>
          )}
        </section>
      </div>
      <style>{`
        html {
          scroll-behavior: smooth;
        }

        @media (max-width: 720px) {
          .home-hero-copy {
            min-height: 390px !important;
            padding: 28px !important;
          }

          .home-mobile-cta {
            display: inline-flex !important;
          }
        }
      `}</style>
    </main>
  );
}
