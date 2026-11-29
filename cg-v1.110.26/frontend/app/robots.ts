import { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/dashboard/',
          '/settings/',
          '/parent/',
          '/professional/',
          '/superadmin/',
          '/court/',
          '/court-portal/',
          '/auth/',
          '/api/',
          '/messages/',
          '/schedule/',
          '/agreements/',
          '/clearfund/',
          '/kidcoms/',
          '/family-files/',
          // Children's pages and family money must never be indexed. The
          // public /kidspace marketing page stays crawlable.
          '/my-circle/',
          '/kids/',
          '/kidspace/',
          '/wallet/',
          '/payments/',
          '/cases/',
        ],
      },
    ],
    sitemap: 'https://www.find-commonground.com/sitemap.xml',
  };
}
