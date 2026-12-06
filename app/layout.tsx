import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VCS People Hub",
  description: "Employees, partners and recruitment in one simple workspace.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
