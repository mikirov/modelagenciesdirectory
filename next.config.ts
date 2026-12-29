import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const isProduction = process.env.NODE_ENV === "production";

if (process.env.VERCEL_ENV === "production" && !process.env.SITE_URL?.startsWith("https://")) {
  throw new Error("SITE_URL must be the https address of the site for a production build. See docs/DEPLOY.md.");
}

// Content-Security-Policy is set per request in proxy.ts because it needs a nonce.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProduction ? [{ key: "Strict-Transport-Security", value: "max-age=63072000" }] : []),
];

const privateHeaders = [
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
  { key: "Cache-Control", value: "private, no-store" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["pdfkit"],
  // Brand images are already sized and member images are served by the app itself.
  images: { unoptimized: true },
  async redirects() {
    return [{ source: "/admin/free-access", destination: "/admin/discount-codes", permanent: false }];
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/app/:path*", headers: privateHeaders },
      { source: "/admin/:path*", headers: privateHeaders },
      { source: "/guardian/:path*", headers: privateHeaders },
      { source: "/agency-invite/:path*", headers: privateHeaders },
      { source: "/invited/:path*", headers: privateHeaders },
      { source: "/api/((?!media/).*)", headers: privateHeaders },
      { source: "/api/media/:path*", headers: privateHeaders.filter(({ key }) => key !== "Cache-Control") },
    ];
  },
};

export default createNextIntlPlugin("./lib/i18n/request.ts")(nextConfig);
