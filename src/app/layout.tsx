import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Samas ERP | Ürün kartları",
  description: "Ürün portföyünüzü Samas ERP ile yönetin.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
