import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  poweredByHeader: false,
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
