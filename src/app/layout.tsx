import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

// Allo by Josh Puckett (SIL Open Font License), from the `allo-font` package.
// The "Friendly" cut has the roundness fixed, so the board's canvas text matches the page.
const allo = localFont({
  src: '../../node_modules/allo-font/fonts/webfonts/AlloVariableFriendly.woff2',
  variable: '--font-allo',
  weight: '100 900',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Ship It: a holiday board game about domains',
  description:
    'A board game for two to six players. Buy domains, build sites on them, and earn credits when others land there. No account needed.',
  openGraph: {
    title: 'Ship It',
    description: 'A holiday board game: buy domains, build sites, earn credits.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#f4f4f1',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={allo.variable}>
      <body>{children}</body>
    </html>
  );
}
