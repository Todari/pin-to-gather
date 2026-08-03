import type {MetadataRoute} from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '핀투게더 | 함께 만드는 여행 계획 지도',
    short_name: '핀투게더',
    description: '친구들과 여행 장소를 한 지도에 모으고 함께 갈 곳을 정해요.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#F7F3E8',
    theme_color: '#3558F4',
    lang: 'ko-KR',
    categories: ['travel', 'productivity', 'social'],
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
      {
        src: '/apple-icon.png',
        sizes: '180x180',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
