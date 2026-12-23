import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VCS People Hub",
  description: "Employees, partners and recruitment in one simple workspace.",
  icons: {
    icon: "/vcs-icon.svg",
    shortcut: "/vcs-icon.svg",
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
