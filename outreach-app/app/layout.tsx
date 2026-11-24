import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Nav, { HealthBanner } from "@/components/Nav";
import { Overlays } from "@/components/ui";
import "./globals.css";

const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Outreach", template: "%s · Outreach" },
  description: "Lead lists, AI-drafted campaigns, multi-mailbox sending and reply tracking.",
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f7f7f8" }, { media: "(prefers-color-scheme: dark)", color: "#0b0c0f" }],
};

// Applies the saved theme before first paint, so there is no light/dark flash.
const THEME = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>
        <div className="shell">
          <Nav />
          <div className="content"><main><HealthBanner />{children}</main></div>
        </div>
        <Overlays />
      </body>
    </html>
  );
}
