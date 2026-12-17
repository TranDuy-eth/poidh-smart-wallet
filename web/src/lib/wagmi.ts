'use client';

import { createConfig, http } from 'wagmi';
import { base, baseSepolia, arbitrum, mainnet } from 'wagmi/chains';
import { coinbaseWallet, safe, injected } from '@wagmi/connectors';

export const wagmiConfig = createConfig({
  chains: [base, baseSepolia, arbitrum, mainnet],
  connectors: [
    coinbaseWallet({
      appName: 'SmartPOIDH',
      preference: 'smartWalletOnly',
    }),
    safe({
      allowedDomains: [/gnosis-safe\.io$/, /app\.safe\.global$/],
      debug: false,
    }),
    injected({
      shimDisconnect: true,
    }),
  ],
  transports: {
    [base.id]: http('https://base-rpc.publicnode.com'),
    [baseSepolia.id]: http('https://sepolia.base.org'),
    [arbitrum.id]: http('https://arb1.arbitrum.io/rpc'),
    [mainnet.id]: http('https://ethereum-rpc.publicnode.com'),
  },
  ssr: true,
});
