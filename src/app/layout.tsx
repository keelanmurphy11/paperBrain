import type { Metadata, Viewport } from "next";
import { QueryProvider } from "@/components/providers/QueryProvider";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { ThemeColor } from "@/components/ui/ThemeColor";
import { ToastHost } from "@/components/ui/ToastHost";
import { DEFAULT_LOOK, lookAttributes, THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";
import "./themes.css";

export const metadata: Metadata = {
  title: "paperBrain",
  description:
    "A personal notes app for capturing research, linking ideas, and finding them fast.",
  applicationName: "paperBrain",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "paperBrain",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  // Paper's background; ThemeColor corrects it for the other looks
  themeColor: "#f6f0e4",
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The script below may change the look before React starts
    <html lang="en" {...lookAttributes(DEFAULT_LOOK)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="apple-mobile-web-app-status-bar-style"
          content="default"
        />
        <meta name="apple-mobile-web-app-title" content="paperBrain" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <link rel="icon" href="/icons/icon-192.png" type="image/png" />
      </head>
      <body className="antialiased">
        <QueryProvider>{children}</QueryProvider>
        <ThemeColor />
        <ToastHost />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
