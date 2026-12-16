import type { Metadata } from "next";

export const metadata: Metadata = { title: "Ajaleye Manager Portal", manifest: "/manager.webmanifest" };

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return children;
}
