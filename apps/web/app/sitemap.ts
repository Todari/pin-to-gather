import type {MetadataRoute} from 'next';

const SITE_URL = 'https://pintogather.todari.dev';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: SITE_URL,
      lastModified: new Date('2026-07-31T00:00:00+09:00'),
      changeFrequency: 'weekly',
      priority: 1,
    },
  ];
}
