import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import './brand.css';

const siteUrl =
  new URL(
    process.env.SITE_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      'https://govt-school-system.onrender.com/',
  ).origin + '/';
const previewImage = `${siteUrl}ss49-zp-nagpur-preview.jpg`;
const erpUrl = `${siteUrl}erp`;

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'Zilla Parishad, Nagpur | School Management Platform by SS49',
  description:
    'School management platform demonstration for Zilla Parishad, Nagpur.',
  alternates: { canonical: erpUrl },
  openGraph: {
    title: 'Zilla Parishad, Nagpur | School Management Platform by SS49',
    description:
      'Connected school operations for families, staff and education officers.',
    url: erpUrl,
    siteName: 'Zilla Parishad, Nagpur | School Management Demo',
    type: 'website',
    images: [
      {
        url: previewImage,
        secureUrl: previewImage,
        type: 'image/jpeg',
        width: 1200,
        height: 630,
        alt: 'Zilla Parishad, Nagpur school management demonstration by SS49 D1T1TECH (OPC) PRIVATE LIMITED',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Zilla Parishad, Nagpur | School Management Platform by SS49',
    description:
      'Connected school operations for families, staff and education officers.',
    images: [previewImage],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
