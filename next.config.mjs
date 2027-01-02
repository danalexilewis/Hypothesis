/** @type {import('next').NextConfig} */
const basePath = process.env.HYPOTHESIS_BASE_PATH ?? '/hypothesis'

const config = {
  ...(process.env.HYPOTHESIS_EXPORT === '1' ? {
    output: 'standalone',
    outputFileTracingExcludes: {
      '/*': ['library/**/*', 'examples/**/*', 'tools/**/*', 'Papers/**/*', 'content/**/*', '.git/**/*', '.env*'],
    },
  } : {}),
  serverExternalPackages: ['webtorrent', 'memory-chunk-store'],
  reactStrictMode: true,
  devIndicators: false,
  // Development only: lets a device on the tailnet load the unbuilt app.
  allowedDevOrigins: ['*.*.ts.net'],
  basePath,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
}

export default config
