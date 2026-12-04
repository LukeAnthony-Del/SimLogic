import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SimLogic",
  description:
    "A digital logic simulator: wire switches and transistors on an endless grid, then save circuits as blocks to build bigger ones.",
  applicationName: "SimLogic",
  appleWebApp: {
    capable: true,
    title: "SimLogic",
    statusBarStyle: "black-translucent",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0f141c",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="h-full overflow-hidden overscroll-none">
        <TooltipProvider delay={400}>{children}</TooltipProvider>
        <Toaster position="top-right" offset={{ top: 60 }} mobileOffset={{ top: 60 }} />
      </body>
    </html>
  );
}
