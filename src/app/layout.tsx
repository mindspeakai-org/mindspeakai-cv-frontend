import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import { Gate } from "@/components/gate";
import { Nav } from "@/components/nav";
import "./globals.css";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Activity demo",
  description: "Record activities and recognise them live",
  robots: { index: false },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Activity" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#18201e" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={geist.variable}>
      <body className="font-sans antialiased">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <Gate>{children}</Gate>
        </main>
      </body>
    </html>
  );
}
