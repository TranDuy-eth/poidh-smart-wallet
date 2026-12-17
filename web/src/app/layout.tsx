import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Instrument_Serif, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

const instrumentSerif = Instrument_Serif({
  weight: '400',
  style: ['normal', 'italic'],
  subsets: ['latin'],
  variable: '--font-serif',
});

const plusJakarta = Plus_Jakarta_Sans({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin'],
  variable: '--font-sans',
});

const jetbrainsMono = JetBrains_Mono({
  weight: ['400', '500', '600'],
  subsets: ['latin'],
  variable: '--font-mono',
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://poidh-smart-wallet.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'SmartPOIDH — Non-Custodial Smart Wallet Studio for POIDH V3',
  description:
    'Fund and manage POIDH V3 bounties directly from Safe{Wallet}, Coinbase Smart Wallet (ERC-4337), or EIP-7702 Smart Accounts with atomic PoidhClaimNFT delivery and zero persistent EOA keys.',
  openGraph: {
    title: 'SmartPOIDH — Fund any bounty. Own the proof.',
    description:
      'Paste any poidh.xyz/d/<cid> draft URL, fund via Safe or Coinbase Smart Wallet, confirm winning claims on-chain, and receive PoidhClaimNFTs directly in your Smart Wallet.',
    url: SITE_URL,
    siteName: 'SmartPOIDH',
    images: [
      {
        url: '/og.png',
        width: 1200,
        height: 630,
        alt: 'SmartPOIDH — Non-Custodial Safe & ERC-4337 Compatibility Layer for POIDH V3',
      },
    ],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SmartPOIDH — Fund any bounty. Own the proof.',
    description:
      'Non-custodial Safe{Wallet}, Coinbase Smart Wallet & EIP-7702 frontend for unmodified POIDH V3 (Base, Arbitrum, Ethereum).',
    images: ['/og.png'],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${instrumentSerif.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
