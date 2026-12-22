import type { NextConfig } from 'next';

const exportPages = process.env.GITHUB_PAGES === 'true';
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '');

const config: NextConfig = {
  ...(exportPages ? { output: 'export', trailingSlash: true } : {}),
  basePath,
  env: {
    NEXT_PUBLIC_STATIC_EXPORT: String(exportPages),
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  // Windows OneDrive may mark generated directories read-only while Next cleans them.
  cleanDistDir: !(
    process.platform === 'win32' && /[\\/]OneDrive(?: - [^\\/]+)?[\\/]/i.test(process.cwd())
  ),
  poweredByHeader: false,
  devIndicators: false,
  experimental: { cpus: 3 },
};
export default config;
