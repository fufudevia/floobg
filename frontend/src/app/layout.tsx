import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
  title: "FlooBG — Détourage IA ultra-précis",
  description: "Détourez vos images au pixel près en quelques secondes. Pipeline IA 10 passes propulsé par IS-Net, BiRefNet et Real-ESRGAN.",
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fr"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* Anti-flash : applique le thème persisté avant le premier rendu */}
      <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("floobg-theme")||"dark";document.documentElement.setAttribute("data-theme",t);}catch(e){}` }} />
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
