import type {Metadata, Viewport} from 'next';
import localFont from 'next/font/local';
import ClientProvider from './ClientProvider';
import './globals.css';

const SITE_URL = 'https://pintogather.todari.dev';
const DESCRIPTION =
  '친구들과 맛집·카페·관광지 후보를 한 지도에 모으고, 갈 곳과 유력 후보를 함께 정하는 실시간 여행 계획 지도.';

const geistSans = localFont({
  src: './fonts/GeistVF.woff',
  variable: '--font-geist-sans',
});
const geistMono = localFont({
  src: './fonts/GeistMonoVF.woff',
  variable: '--font-geist-mono',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: '핀투게더',
  title: {
    default: '핀투게더 | 함께 만드는 여행 계획 지도',
    template: '%s | 핀투게더',
  },
  description: DESCRIPTION,
  keywords: ['여행 계획', '여행 지도', '맛집 지도', '여행 장소 추천', '친구 여행', '실시간 지도'],
  category: 'travel',
  creator: 'Todari',
  publisher: 'Todari',
  authors: [{name: 'Todari', url: 'https://todari.dev'}],
  icons: {
    icon: [
      {url: '/favicon.ico', sizes: '32x32'},
      {url: '/icon.svg', type: 'image/svg+xml'},
    ],
    apple: [{url: '/apple-icon.png', sizes: '180x180', type: 'image/png'}],
  },
  manifest: '/manifest.webmanifest',
  formatDetection: {
    address: false,
    email: false,
    telephone: false,
  },
  openGraph: {
    type: 'website',
    siteName: '핀투게더',
    locale: 'ko_KR',
    title: '핀투게더 | 함께 만드는 여행 계획 지도',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: '핀투게더 | 함께 만드는 여행 계획 지도',
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#3558F4',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <ClientProvider>{children}</ClientProvider>
      </body>
    </html>
  );
}
