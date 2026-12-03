/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server for the web container (Dockerfile). `pnpm start` still works for local runs and Playwright.
  output: 'standalone',
  images: {
    unoptimized: true,
  },
}

export default nextConfig
