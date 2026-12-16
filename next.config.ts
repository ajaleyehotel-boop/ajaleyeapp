import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [{ source: "/car-wash/offline-sw.js", headers: [
      { key: "Service-Worker-Allowed", value: "/car-wash" },
      { key: "Cache-Control", value: "no-cache" },
    ] }];
  },
  experimental: { agentUpgrade: "security" },
  async redirects() {
    return [
      { source: "/owner/dashboard", has: [{ type: "query", key: "module", value: "audit" }], destination: "/owner/audit", permanent: false },
      { source: "/owner/dashboard", has: [{ type: "query", key: "module", value: "staff" }], destination: "/owner/staff", permanent: false },
      { source: "/owner/dashboard", has: [{ type: "query", key: "module", value: "reports" }], destination: "/owner/reports", permanent: false },
    ];
  },
};
export default nextConfig;
