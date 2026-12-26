/** @type {import('next').NextConfig} */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig = {
  // Exported as a static site so it can be hosted on GitHub Pages.
  output: "export",
  images: { unoptimized: true },
  devIndicators: false,
  basePath: basePath || undefined,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
};

export default nextConfig;