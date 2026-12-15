import type { MetadataRoute } from 'next';
import { withBase } from '@/lib/base-path';

/** Lets phones "install" the site as an icon on the home screen (opens full-screen like an app). Guards land on /gate (home redirects them). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ระบบขออนุญาตเข้าพื้นที่ — น้ำตาลสุรินทร์',
    short_name: 'เข้าพื้นที่',
    description: 'ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน',
    // the manifest's own link gets the base path from Next; the addresses inside it do not
    start_url: withBase('/'),
    scope: withBase('/'),
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#0e3a5f',
    lang: 'th',
    icons: [
      { src: withBase('/icons/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: withBase('/icons/icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
    shortcuts: [{ name: 'ตรวจเข้า-ออก (รปภ.)', short_name: 'รปภ.', url: withBase('/gate') }],
  };
}
