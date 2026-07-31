import type {Metadata} from 'next';
import {HomePage} from '@/components/HomePage';

const SITE_URL = 'https://pintogather.todari.dev';
const DESCRIPTION =
  '친구들과 맛집·카페·관광지 후보를 한 지도에 모으고, 갈 곳과 유력 후보를 함께 정하는 실시간 여행 계획 지도.';

export const metadata: Metadata = {
  title: {
    absolute: '친구들과 함께 만드는 여행 계획 지도 | 핀투게더',
  },
  description: DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    url: SITE_URL,
    siteName: '핀투게더',
    locale: 'ko_KR',
    title: '핀투게더 | 친구들과 함께 만드는 여행 계획 지도',
    description: DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: '핀투게더 | 친구들과 함께 만드는 여행 계획 지도',
    description: DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
};

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: '핀투게더',
      alternateName: 'Pin To Gather',
      url: SITE_URL,
      description: DESCRIPTION,
      inLanguage: 'ko-KR',
    },
    {
      '@type': 'WebApplication',
      '@id': `${SITE_URL}/#application`,
      name: '핀투게더',
      alternateName: 'Pin To Gather',
      url: SITE_URL,
      description: DESCRIPTION,
      applicationCategory: 'TravelApplication',
      operatingSystem: 'Web',
      browserRequirements: 'Requires JavaScript',
      inLanguage: 'ko-KR',
      isAccessibleForFree: true,
      offers: {
        '@type': 'Offer',
        price: 0,
        priceCurrency: 'KRW',
      },
      featureList: [
        '친구들과 실시간으로 장소 검색',
        '여행 후보와 갈 곳 그룹화',
        '장소별 의견과 메모 공유',
        '네이버 지도 장소 정보와 길찾기 연결',
      ],
    },
  ],
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{__html: JSON.stringify(structuredData).replace(/</g, '\\u003c')}}
      />
      <HomePage />
    </>
  );
}
