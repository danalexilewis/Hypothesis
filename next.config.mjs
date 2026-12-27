import { createMDX } from 'fumadocs-mdx/next'

const withMDX = createMDX()

/** @type {import('next').NextConfig} */
const basePath = process.env.HYPOTHESIS_BASE_PATH ?? '/hypothesis'

const config = {
  ...(process.env.HYPOTHESIS_EXPORT === '1' ? {
    output: 'standalone',
    outputFileTracingExcludes: {
      '/*': ['library/**/*', 'examples/**/*', 'tools/**/*', 'Papers/**/*', 'content/**/*', '.git/**/*', '.env*'],
    },
  } : {}),
  reactStrictMode: true,
  basePath,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
}

export default withMDX(config)
