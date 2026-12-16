import type { Metadata } from "next";

export const metadata: Metadata = { manifest: "/owner.webmanifest" };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
