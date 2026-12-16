/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    cpus: 1,
  },
  // Required by Node at runtime instead of bundled: unzipper (inside exceljs) has an
  // optional require of '@aws-sdk/client-s3' that the bundler would otherwise fail on.
  serverExternalPackages: ["exceljs"],
}

export default nextConfig
