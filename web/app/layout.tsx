import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Thai } from 'next/font/google';
import './globals.css';

const thai = Noto_Sans_Thai({ subsets: ['thai', 'latin'], weight: ['400', '500', '600', '700'], variable: '--font-thai' });

export const metadata: Metadata = {
  title: 'ระบบขออนุญาตเข้าพื้นที่ | บริษัท น้ำตาลสุรินทร์ จำกัด',
  description: 'ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0e3a5f' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={thai.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
