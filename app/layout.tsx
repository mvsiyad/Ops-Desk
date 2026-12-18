import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Service overview | Ops Desk',
  description: 'Monitor traffic, reliability, and spend across your services.',
};

export const viewport: Viewport = { themeColor: '#080809' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
