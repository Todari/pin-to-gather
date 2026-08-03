import type {Metadata} from 'next';

export const metadata: Metadata = {
  title: '공유 여행 지도',
  description: '친구들과 장소를 모으고 의견을 나누는 핀투게더 공유 여행 지도입니다.',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
  },
  referrer: 'no-referrer',
};

export default function BoardLayout({children}: Readonly<{children: React.ReactNode}>) {
  return children;
}
