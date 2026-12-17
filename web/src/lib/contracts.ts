import { parseAbi, encodeFunctionData, type Address } from 'viem';
import onchainProof from '@/data/onchainProof.json';

export type SupportedChainId = 8453 | 84532 | 42161 | 1;

export interface ChainConfig {
  id: SupportedChainId;
  slug: 'base' | 'base-sepolia' | 'arbitrum' | 'mainnet';
  name: string;
  explorer: string;
  rpcUrl: string;
  poidhV3: Address;
  poidhNft: Address;
  directory: Address | null;
  delegateImpl: Address | null;
  supportsEip7702: boolean;
  poidhFrontendOffset: number;
}

export const CHAINS_CONFIG: Record<SupportedChainId, ChainConfig> = {
  8453: {
    id: 8453,
    slug: 'base',
    name: 'Base Mainnet',
    explorer: 'https://basescan.org',
    rpcUrl: 'https://base-rpc.publicnode.com',
    poidhV3: '0x5555Fa783936C260f77385b4E153B9725feF1719',
    poidhNft: '0x27E117Cc9A8DA363442e7Bd0618939E3EEEACF6A',
    directory: onchainProof.baseMainnet.directory as Address,
    delegateImpl: onchainProof.baseMainnet.delegateImpl as Address,
    supportsEip7702: true,
    poidhFrontendOffset: 986,
  },
  84532: {
    id: 84532,
    slug: 'base-sepolia',
    name: 'Base Sepolia (Live E2E)',
    explorer: 'https://sepolia.basescan.org',
    rpcUrl: 'https://sepolia.base.org',
    poidhV3: onchainProof.baseSepoliaE2E.poidhV3 as Address,
    poidhNft: onchainProof.baseSepoliaE2E.poidhNft as Address,
    directory: onchainProof.baseSepoliaE2E.directory as Address,
    delegateImpl: onchainProof.baseSepoliaE2E.delegateImpl as Address,
    supportsEip7702: true,
    poidhFrontendOffset: 0,
  },
  42161: {
    id: 42161,
    slug: 'arbitrum',
    name: 'Arbitrum One',
    explorer: 'https://arbiscan.io',
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    poidhV3: '0x5555Fa783936C260f77385b4E153B9725feF1719',
    poidhNft: '0x0000000000000000000000000000000000000000',
    directory: null,
    delegateImpl: null,
    supportsEip7702: true,
    poidhFrontendOffset: 0,
  },
  1: {
    id: 1,
    slug: 'mainnet',
    name: 'Ethereum Mainnet',
    explorer: 'https://etherscan.io',
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    poidhV3: '0xE731dFadBFf20542E10D09D26Fc71445C70d4232',
    poidhNft: '0x0000000000000000000000000000000000000000',
    directory: null,
    delegateImpl: null,
    supportsEip7702: true,
    poidhFrontendOffset: 0,
  },
};

export const POIDH_V3_ABI = parseAbi([
  'function bountyCounter() view returns (uint256)',
  'function claimCounter() view returns (uint256)',
  'function bounties(uint256) view returns (uint256 id, address issuer, string name, string description, uint256 amount, address claimer, uint256 createdAt, uint256 claimId)',
  'function claims(uint256) view returns (uint256 id, address issuer, uint256 bountyId, address bountyIssuer, string name, string description, uint256 createdAt, bool accepted)',
  'function bountyClaims(uint256, uint256) view returns (uint256)',
  'function bountyCurrentVotingClaim(uint256) view returns (uint256)',
  'function bountyVotingTracker(uint256) view returns (uint256 yes, uint256 no, uint256 deadline)',
  'function createSoloBounty(string name, string description) payable',
  'function createOpenBounty(string name, string description) payable',
  'function acceptClaim(uint256 bountyId, uint256 claimId)',
  'function submitClaimForVote(uint256 bountyId, uint256 claimId)',
  'function resolveVote(uint256 bountyId)',
  'function cancelSoloBounty(uint256 bountyId)',
  'function cancelOpenBounty(uint256 bountyId)',
  'function withdrawTo(address to)',
  'event BountyCreated(uint256 indexed id, address indexed issuer, string title, string description, uint256 amount, uint256 createdAt, bool isOpenBounty, uint256 round)',
  'event ClaimCreated(uint256 indexed id, address indexed issuer, uint256 indexed bountyId, address bountyIssuer, string title, string description, uint256 createdAt, string imageUri, uint256 round)',
]);

export const POIDH_NFT_ABI = parseAbi([
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
]);

export const DIRECTORY_ABI = [
  {
    type: 'function',
    name: 'getRecordsByOwner',
    stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [
      {
        name: '',
        type: 'tuple[]',
        components: [
          { name: 'owner', type: 'address' },
          { name: 'proxy', type: 'address' },
          { name: 'bountyId', type: 'uint256' },
          { name: 'isOpenBounty', type: 'bool' },
          { name: 'draftCid', type: 'string' },
          { name: 'createdAt', type: 'uint256' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'getProxyForBounty',
    stateMutability: 'view',
    inputs: [{ name: 'bountyId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
] as const;

export const DELEGATE_ABI = parseAbi([
  'function owner() view returns (address)',
  'function initialized() view returns (bool)',
  'function initializeAndCreate(address ownerSmartWallet, bool isOpenBounty, string title, string description, string draftCid, uint256 bountyAmount, bool refundDust) payable returns (uint256 bountyId)',
  'function acceptClaimAndDeliverNFT(uint256 bountyId, uint256 claimId)',
  'function submitClaimForVote(uint256 bountyId, uint256 claimId)',
  'function resolveVoteAndDeliverNFT(uint256 bountyId, uint256 expectedClaimId)',
  'function cancelAndWithdrawToOwner(uint256 bountyId, bool isOpenBounty)',
  'function sweepNftToOwner(uint256 claimId)',
  'function sweepFundsToOwner()',
]);

export function buildSafeTxBuilderJson(params: {
  chainId: number;
  to: Address;
  valueWei?: string;
  data: `0x${string}`;
  methodLabel: string;
}) {
  return {
    version: '1.0',
    chainId: String(params.chainId),
    createdAt: Date.now(),
    meta: {
      name: `SmartPOIDH: ${params.methodLabel}`,
      description: 'Generated by SmartPOIDH non-custodial POIDH V3 compatibility layer (POIDH Base #1608)',
      txBuilderVersion: '1.16.5',
    },
    transactions: [
      {
        to: params.to,
        value: params.valueWei ?? '0',
        data: params.data,
        contractMethod: null,
        contractInputsValues: null,
      },
    ],
  };
}

export function encodeDelegateCall(
  fn: 'initializeAndCreate' | 'acceptClaimAndDeliverNFT' | 'submitClaimForVote' | 'resolveVoteAndDeliverNFT' | 'cancelAndWithdrawToOwner' | 'sweepNftToOwner' | 'sweepFundsToOwner',
  args: readonly unknown[]
): `0x${string}` {
  return encodeFunctionData({
    abi: DELEGATE_ABI,
    functionName: fn,
    args: args as never,
  });
}
