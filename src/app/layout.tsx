import type { Metadata, Viewport } from 'next';
import './globals.css';
import AuthGate from '@/components/AuthGate';
import { THEME_SCRIPT } from '@/lib/theme';
export const metadata: Metadata = { title: 'CladCan Estimating Hub' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f4f5f2' }, { media: '(prefers-color-scheme: dark)', color: '#16181c' }] };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head>
    <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
    <link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@500;600&display=swap" />
  </head><body><AuthGate>{children}</AuthGate></body></html>;
}
