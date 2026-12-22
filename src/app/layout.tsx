import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { sitePath } from '@/lib/site';
import './globals.css';
import './responsive.css';

const pretendard = localFont({
  src: '../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2',
  weight: '45 920',
  display: 'swap',
});
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_ORIGIN || (host ? 'https://' + host : 'http://localhost:3000')),
  icons: { icon: sitePath('/favicon.ico') },
  title: '동네 사장님 AI 손님 진단서 | 로컬 GEO 클리닉',
  description:
    '동네 가게의 AI 추천 순위와 자주 인용되는 출처를 확인하고 매장별 실행 처방전을 받아보세요.',
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className={pretendard.className}>{children}</body>
    </html>
  );
}
