import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: [
    '@mediadrop/shared',
    '@mediadrop/config',
    '@mediadrop/api-client',
    '@mediadrop/ui',
  ],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
