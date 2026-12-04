import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["heic-convert", "sharp"],
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingRoot: import.meta.dirname,
  async rewrites() {
    // Operator-uploaded venue/event photos saved in the database (no Supabase env) keep
    // /photos/... URLs. Real files in public/ win; only missing paths fall through.
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [
        { source: "/photos/venues/:path*", destination: "/api/venue-assets/venues/:path*" },
        { source: "/photos/events/:path*", destination: "/api/venue-assets/events/:path*" },
        { source: "/photos/profiles/:path*", destination: "/api/venue-assets/profiles/:path*" },
      ],
    };
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "s1.ticketm.net",
      },
      {
        protocol: "https",
        hostname: "media.ticketmaster.com",
      },
    ],
  },
};

export default nextConfig;
