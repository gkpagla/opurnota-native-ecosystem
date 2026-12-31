import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AdminSessionProvider } from '@/src/lib/admin-session';
import { THEME_BOOT_SCRIPT } from '@/src/ui/theme';
import './globals.css';

export const metadata: Metadata = {
  title: 'Opurnota Admin',
  description: 'Opurnota master admin panel',
  manifest: '/manifest.json',
  icons: { icon: '/icon.svg', apple: '/opurnota-app-192.png' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#EDF7F6' },
    { media: '(prefers-color-scheme: dark)', color: '#062C30' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" translate="no" suppressHydrationWarning>
      <head>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap" />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <AdminSessionProvider>{children}</AdminSessionProvider>
      </body>
    </html>
  );
}
