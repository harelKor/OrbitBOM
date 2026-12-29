import type { Metadata, Viewport } from "next";
import { Geist_Mono, Jost, Rubik } from "next/font/google";
import { GridGlide } from "@/components/shell/GridGlide";
import { HebrewMode } from "@/components/shell/Hebrew";
import { OfflineSupport } from "@/components/shell/OfflineSupport";
import { CallCostHints } from "@/components/ui/CallCost";
import { APPEARANCE_SCRIPT, SHADE_SCRIPT, STYLES_SCRIPT, UI_SCALE_SCRIPT } from "@/components/shell/boot-scripts";
import "./globals.css";

// Jost is a Futura-style geometric face, close to the type on 1690orbit.com.
const jost = Jost({
  variable: "--font-jost",
  subsets: ["latin"],
  style: ["normal", "italic"],
  weight: ["400", "500", "600", "700", "800", "900"],
  // No stand-in face of its own: it has Hebrew letters, and would draw them before Rubik does.
  fallback: [],
  adjustFontFallback: false,
});

// Hebrew letters for Hebrew mode: Jost has none. Hebrew subset only and no fallback face, so it
// never stands in for Latin letters; the file downloads only when Hebrew is on the page.
const rubik = Rubik({
  variable: "--font-hebrew",
  subsets: ["hebrew"],
  preload: false,
  fallback: [],
  adjustFontFallback: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "OrbitParts",
  applicationName: "OrbitParts",
  icons: { icon: [{ url: "/orbit-icon.png", type: "image/png" }, { url: "/favicon.ico" }], apple: "/apple-icon.png" },
  description: "Team 1690 bill of materials, inventory and Onshape integration",
  // Opened from the home screen, phones run the app without the browser's address bar. Next writes
  // mobile-web-app-capable from appleWebApp; older iPhones still read the apple- one.
  appleWebApp: { capable: true, title: "OrbitParts", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0000cc",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${jost.variable} ${rubik.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: SHADE_SCRIPT + APPEARANCE_SCRIPT + UI_SCALE_SCRIPT + STYLES_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        {children}
        <OfflineSupport />
        <GridGlide />
        <HebrewMode />
        <CallCostHints />
      </body>
    </html>
  );
}
