import type { MetadataRoute } from 'next';

/** Lets phones "install" the site as an icon on the home screen (opens full-screen like an app). Guards land on /gate (home redirects them). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ระบบขออนุญาตเข้าพื้นที่ — น้ำตาลสุรินทร์',
    short_name: 'เข้าพื้นที่',
    description: 'ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#0e3a5f',
    lang: 'th',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
    shortcuts: [{ name: 'ตรวจเข้า-ออก (รปภ.)', short_name: 'รปภ.', url: '/gate' }],
  };
}
