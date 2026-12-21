import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Thai } from 'next/font/google';
import { ConfirmHost } from '@/components/confirm';
import { SelectHost } from '@/components/select-host';
import './globals.css';

const thai = Noto_Sans_Thai({ subsets: ['thai', 'latin'], weight: ['400', '500', '600', '700'], variable: '--font-thai' });

export const metadata: Metadata = {
  appleWebApp: { capable: true, title: 'เข้าพื้นที่', statusBarStyle: 'default' },
  title: 'ระบบขออนุญาตเข้าพื้นที่ | บริษัท น้ำตาลสุรินทร์ จำกัด',
  description: 'ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1f1658' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={thai.variable} suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>{children}<ConfirmHost /><SelectHost /></body>
    </html>
  );
}
