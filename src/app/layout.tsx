import type { Metadata } from "next";
import type { Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Samas ERP",
  description: "Samas ERP stok ve ürün yönetimi.",
  applicationName: "Samas ERP",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Samas ERP",
  },
  icons: {
    apple: "/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#090b12",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
