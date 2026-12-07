import type { NextConfig } from 'next';

// The frontend is exported as static files. Everything dynamic lives in the
// Netlify Server at netlify/server/index.ts, reached over a WebSocket.
const config: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
  reactStrictMode: false,
  devIndicators: false,
};

export default config;
