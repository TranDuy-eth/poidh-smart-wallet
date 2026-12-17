'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  useAccount,
  useChainId,
  useConnect,
  useDisconnect,
  usePublicClient,
  useSendTransaction,
  useSwitchChain,
  useWriteContract,
} from 'wagmi';
import { createPublicClient, createWalletClient, decodeEventLog, formatEther, http, parseEther, type Address } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { base, baseSepolia, arbitrum, mainnet } from 'wagmi/chains';
import {
  CHAINS_CONFIG,
  DELEGATE_ABI,
  DIRECTORY_ABI,
  POIDH_V3_ABI,
  buildSafeTxBuilderJson,
  encodeDelegateCall,
  type SupportedChainId,
} from '@/lib/contracts';
import onchainProof from '@/data/onchainProof.json';

const DEFAULT_DRAFT_URL = 'https://poidh.xyz/d/bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm';
const RECOVERY_STORAGE_KEY = 'smartpoidh_recovery_v1';

interface DraftData {
  cid: string;
  title: string;
  description: string;
  chain: string;
  amountEth: string;
  isOpenBounty: boolean;
}

interface RecentDraft {
  cid: string;
  title: string;
  url: string;
  badge: string;
}

interface RecoverySession {
  chainId: SupportedChainId;
  ownerSmartWallet: Address;
  runnerAddress: Address;
  runnerKey: `0x${string}`;
  draftCid: string;
  title: string;
  description: string;
  isOpenBounty: boolean;
  amountEth: string;
  createdAt: string;
}

interface DirectoryRecord {
  owner: Address;
  proxy: Address;
  bountyId: bigint;
  isOpenBounty: boolean;
  draftCid: string;
  createdAt: bigint;
}

interface BountyClaimView {
  claimId: string;
  title: string;
  description: string;
  issuer: string;
  uri: string;
  accepted: boolean;
  nftOwner: string | null;
}

interface BountyView {
  chainId: SupportedChainId;
  onChainId: string;
  frontendId: number;
  issuer: string;
  title: string;
  description: string;
  amountEth: string;
  claimer: string;
  acceptedClaimId: string;
  proxyAddress: Address | null;
  smartWalletOwner: Address | null;
  votingClaimId: string;
  isMultiplayer: boolean;
  claims: BountyClaimView[];
}

function shortAddr(addr?: string | null) {
  if (!addr) return '—';
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function getViemChain(chainId: SupportedChainId) {
  if (chainId === 8453) return base;
  if (chainId === 84532) return baseSepolia;
  if (chainId === 42161) return arbitrum;
  return mainnet;
}

function BrandVaultMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#0C1726" />
      <rect x="6.5" y="7.5" width="19" height="17" rx="4" stroke="#FAF9F5" strokeWidth="1.6" />
      <circle cx="16" cy="16" r="4.2" fill="#D9383A" />
      <circle cx="16" cy="16" r="1.5" fill="#FAF9F5" />
      <path d="M21 11.5H23" stroke="#0052FF" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function HeroVaultIllustration() {
  return (
    <svg
      viewBox="0 0 420 260"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ width: '100%', height: 'auto', display: 'block' }}
      aria-label="Smart Wallet Vault connected via EIP-7702 to POIDH Claim NFT"
    >
      {/* Subtle architectural backdrop */}
      <rect x="14" y="18" width="392" height="224" rx="20" fill="#FAF9F5" stroke="#E4E1D7" strokeWidth="1.5" />
      <circle cx="330" cy="72" r="56" fill="#EBF1FF" />
      <circle cx="96" cy="186" r="44" fill="#FFF1F1" />

      {/* Left: Multi-Sig Smart Vault */}
      <g>
        <rect x="38" y="68" width="124" height="124" rx="16" fill="#0C1726" />
        <rect x="48" y="78" width="104" height="104" rx="10" stroke="#25364F" strokeWidth="1.5" />
        {/* Vault dial */}
        <circle cx="100" cy="126" r="24" fill="#16263D" stroke="#4D6282" strokeWidth="1.5" />
        <circle cx="100" cy="126" r="10" fill="#0052FF" />
        <circle cx="100" cy="126" r="3.5" fill="#FFFFFF" />
        {/* 2-of-3 Signer pips */}
        <circle cx="80" cy="166" r="4" fill="#10B981" />
        <circle cx="100" cy="166" r="4" fill="#10B981" />
        <circle cx="120" cy="166" r="4" fill="#33455E" />
        <text x="100" y="96" textAnchor="middle" fill="#9FB0C7" fontSize="9.5" fontFamily="monospace" fontWeight="600">
          SMART VAULT
        </text>
      </g>

      {/* Center: Ephemeral EIP-7702 Bridge Arc */}
      <path
        d="M162 114 C 192 78, 228 78, 256 114"
        stroke="#0052FF"
        strokeWidth="2.2"
        strokeDasharray="5 4"
        strokeLinecap="round"
      />
      <path
        d="M256 150 C 228 184, 192 184, 162 150"
        stroke="#D9383A"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <polygon points="166,146 158,151 167,156" fill="#D9383A" />
      <rect x="180" y="118" width="58" height="24" rx="12" fill="#FFFFFF" stroke="#CCC8BA" strokeWidth="1.3" />
      <text x="209" y="133.5" textAnchor="middle" fill="#0C1726" fontSize="9.5" fontFamily="monospace" fontWeight="700">
        7702
      </text>

      {/* Right: POIDH Bounty & Claim NFT Card */}
      <g>
        <rect x="258" y="48" width="128" height="164" rx="14" fill="#FFFFFF" stroke="#CCC8BA" strokeWidth="1.5" />
        <rect x="270" y="60" width="104" height="72" rx="9" fill="#0C1726" />
        {/* Stylized mountain/proof geometric art inside NFT frame */}
        <circle cx="348" cy="82" r="11" fill="#D9383A" />
        <path d="M270 120 L302 92 L326 112 L346 98 L374 124 L374 132 L270 132 Z" fill="#0052FF" opacity="0.88" />
        <path d="M270 126 L296 108 L322 126 L374 126 L374 132 L270 132 Z" fill="#1E3A5F" />
        {/* Metadata lines */}
        <text x="272" y="152" fill="#0C1726" fontSize="11" fontFamily="sans-serif" fontWeight="700">
          PoidhClaimNFT
        </text>
        <text x="272" y="167" fill="#687588" fontSize="9.5" fontFamily="monospace">
          ownerOf(id) = Vault
        </text>
        {/* Verified Seal Badge */}
        <rect x="272" y="179" width="100" height="20" rx="10" fill="#ECFDF3" stroke="#B7EBD0" />
        <circle cx="284" cy="189" r="5" fill="#067647" />
        <path d="M281.8 189 L283.4 190.6 L286.4 187.4" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="294" y="192.5" fill="#067647" fontSize="9" fontFamily="monospace" fontWeight="700">
          PROOF OWNED
        </text>
      </g>
    </svg>
  );
}

function WalletConnectorIcon({ id }: { id: string }) {
  const lower = id.toLowerCase();
  if (lower.includes('coinbase')) {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="7" fill="#0052FF" />
        <circle cx="12" cy="12" r="6" fill="#FFFFFF" />
        <rect x="10" y="10" width="4" height="4" rx="1" fill="#0052FF" />
      </svg>
    );
  }
  if (lower.includes('safe')) {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect width="24" height="24" rx="7" fill="#12FF80" />
        <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" stroke="#0C1726" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="2" fill="#0C1726" />
      </svg>
    );
  }
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect width="24" height="24" rx="7" fill="#0C1726" />
      <path d="M7 9.5H17V15.5C17 16.3 16.3 17 15.5 17H8.5C7.7 17 7 16.3 7 15.5V9.5Z" stroke="#FFFFFF" strokeWidth="1.5" />
      <circle cx="14.5" cy="13" r="1" fill="#D9383A" />
    </svg>
  );
}

function connectorSubtitle(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes('coinbase')) return 'ERC-4337 Passkey Smart Wallet';
  if (lower.includes('safe')) return 'Multi-sig Safe{Wallet} / App';
  return 'MetaMask, Rabby, or EIP-7702 EOA';
}

export default function HomePage() {
  const { address, isConnected } = useAccount();
  const activeChainId = useChainId();
  const { connectors, connect, isPending: isConnecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const { writeContractAsync } = useWriteContract();
  const wagmiPub = usePublicClient();

  const [selectedChainId, setSelectedChainId] = useState<SupportedChainId>(8453);
  const [activeTab, setActiveTab] = useState<'create' | 'manage' | 'proof'>('create');
  const [walletMode, setWalletMode] = useState<'disconnected' | 'contract-wallet' | 'eip7702-eoa' | 'standard-eoa'>('disconnected');
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);

  // Draft state
  const [draftUrl, setDraftUrl] = useState(DEFAULT_DRAFT_URL);
  const [draftCid, setDraftCid] = useState('bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm');
  const [title, setTitle] = useState('Visualize the global Base economy');
  const [description, setDescription] = useState('');
  const [amountEth, setAmountEth] = useState('0.004');
  const [isOpenBounty, setIsOpenBounty] = useState(true);
  const [recentDrafts, setRecentDrafts] = useState<RecentDraft[]>([]);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState(false);

  // Execution & recovery state
  const [txStatus, setTxStatus] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{ bountyId: string; proxy: string; txHash: string; chainId: SupportedChainId } | null>(null);
  const [recovery, setRecovery] = useState<RecoverySession | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Manage state
  const [ownerRecords, setOwnerRecords] = useState<DirectoryRecord[]>([]);
  const [inspectChainId, setInspectChainId] = useState<SupportedChainId>(84532);
  const [inspectBountyId, setInspectBountyId] = useState('0');
  const [bountyView, setBountyView] = useState<BountyView | null>(null);
  const [bountyLoading, setBountyLoading] = useState(false);
  const [bountyError, setBountyError] = useState<string | null>(null);
  const [manageNotice, setManageNotice] = useState<string | null>(null);

  const cfg = CHAINS_CONFIG[selectedChainId];

  // Load initial #1608 draft, recent drafts, and any saved recovery session
  useEffect(() => {
    loadDraft(DEFAULT_DRAFT_URL);
    fetch('/api/drafts/recent')
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j?.drafts)) setRecentDrafts(j.drafts);
      })
      .catch(() => {});
    try {
      const raw = localStorage.getItem(RECOVERY_STORAGE_KEY);
      if (raw) setRecovery(JSON.parse(raw));
    } catch {}
    inspectBounty(84532, '0');
  }, []);

  // Detect connected wallet bytecode (Contract Smart Wallet vs EIP-7702 EOA vs Standard EOA)
  useEffect(() => {
    if (!isConnected || !address) {
      setWalletMode('disconnected');
      return;
    }
    setWalletMenuOpen(false);
    const pub = createPublicClient({
      chain: getViemChain(selectedChainId),
      transport: http(cfg.rpcUrl),
    });
    pub
      .getCode({ address })
      .then((code) => {
        if (!code || code === '0x') {
          setWalletMode('standard-eoa');
        } else if (code.toLowerCase().startsWith('0xef0100')) {
          setWalletMode('eip7702-eoa');
        } else {
          setWalletMode('contract-wallet');
        }
      })
      .catch(() => setWalletMode('contract-wallet'));

    if (cfg.directory) {
      pub
        .readContract({
          address: cfg.directory,
          abi: DIRECTORY_ABI,
          functionName: 'getRecordsByOwner',
          args: [address],
        })
        .then((recs) => setOwnerRecords([...recs]))
        .catch(() => setOwnerRecords([]));
    } else {
      setOwnerRecords([]);
    }
  }, [isConnected, address, selectedChainId, cfg.rpcUrl, cfg.directory]);

  async function loadDraft(urlOrCid: string) {
    setDraftLoading(true);
    setDraftError(null);
    try {
      const res = await fetch(`/api/draft?url=${encodeURIComponent(urlOrCid)}`);
      const j = (await res.json()) as DraftData & { error?: string };
      if (!res.ok || j.error) throw new Error(j.error || 'Failed to load draft');
      setDraftCid(j.cid);
      setTitle(j.title);
      setDescription(j.description);
      setAmountEth(j.amountEth || '0.001');
      setIsOpenBounty(Boolean(j.isOpenBounty));
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : 'Failed to parse draft URL');
    } finally {
      setDraftLoading(false);
    }
  }

  async function inspectBounty(cId: SupportedChainId, bId: string) {
    setBountyLoading(true);
    setBountyError(null);
    try {
      const res = await fetch(`/api/bounty?chainId=${cId}&id=${encodeURIComponent(bId)}`);
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error || 'Failed to load bounty');
      setBountyView(j as BountyView);
    } catch (e) {
      setBountyError(e instanceof Error ? e.message : 'Failed to inspect bounty');
    } finally {
      setBountyLoading(false);
    }
  }

  function saveRecoverySession(session: RecoverySession | null) {
    setRecovery(session);
    try {
      if (session) localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(session));
      else localStorage.removeItem(RECOVERY_STORAGE_KEY);
    } catch {}
  }

  async function handleCreateBounty() {
    setTxError(null);
    setTxStatus(null);
    setCreatedResult(null);

    if (!isConnected || !address) {
      setWalletMenuOpen(true);
      return;
    }

    const parsedAmount = parseEther(amountEth || '0');
    if (parsedAmount < parseEther('0.001')) {
      setTxError('POIDH V3 enforces a minimum bounty amount of 0.001 ETH.');
      return;
    }

    if (activeChainId !== selectedChainId && switchChain) {
      try {
        await switchChain({ chainId: selectedChainId });
      } catch {
        setTxError(`Please switch your wallet to ${cfg.name} (chainId ${selectedChainId}).`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      // Direct mode for EIP-7702 Smart Accounts (0xef0100...) or EOAs
      if (walletMode === 'eip7702-eoa' || walletMode === 'standard-eoa') {
        setTxStatus('Submitting directly to unmodified PoidhV3 (msg.sender == tx.origin satisfied natively)...');
        const hash = await writeContractAsync({
          address: cfg.poidhV3,
          abi: POIDH_V3_ABI,
          functionName: isOpenBounty ? 'createOpenBounty' : 'createSoloBounty',
          args: [title, description],
          value: parsedAmount,
        });
        setTxStatus(`Broadcasted direct PoidhV3 creation: ${hash}`);
        if (wagmiPub) {
          const rec = await wagmiPub.waitForTransactionReceipt({ hash });
          let bId = '?';
          for (const log of rec.logs) {
            if (log.address.toLowerCase() === cfg.poidhV3.toLowerCase()) {
              try {
                const dec = decodeEventLog({ abi: POIDH_V3_ABI, data: log.data, topics: log.topics });
                if (dec.eventName === 'BountyCreated') bId = dec.args.id.toString();
              } catch {}
            }
          }
          setCreatedResult({ bountyId: bId, proxy: address, txHash: hash, chainId: selectedChainId });
        }
        return;
      }

      // Contract Smart Wallet mode (Safe / Coinbase Smart Wallet / ERC-4337) -> Ephemeral EIP-7702 Proxy
      if (!cfg.delegateImpl || !cfg.directory) {
        throw new Error(`EIP-7702 Delegate is deployed on Base Mainnet (8453) and Base Sepolia (84532). Switch to Base or use an EIP-7702 Smart Account on ${cfg.name}.`);
      }

      const runnerKey = generatePrivateKey();
      const runner = privateKeyToAccount(runnerKey);
      const session: RecoverySession = {
        chainId: selectedChainId,
        ownerSmartWallet: address,
        runnerAddress: runner.address,
        runnerKey,
        draftCid,
        title,
        description,
        isOpenBounty,
        amountEth,
        createdAt: new Date().toISOString(),
      };
      // CRITICAL: Persist crash-recovery state BEFORE funding ephemeral runner
      saveRecoverySession(session);

      const gasBuffer = parseEther('0.0002');
      const totalToFund = parsedAmount + gasBuffer;

      setTxStatus(`Step 1/2: Confirm ${formatEther(totalToFund)} ETH transfer from your Smart Wallet (includes 0.0002 ETH refundable gas buffer)...`);
      const fundHash = await sendTransactionAsync({
        to: runner.address,
        value: totalToFund,
      });

      const pub = createPublicClient({ chain: getViemChain(selectedChainId), transport: http(cfg.rpcUrl) });
      await pub.waitForTransactionReceipt({ hash: fundHash });

      await executeRunnerInit(session);
    } catch (e) {
      setTxError(e instanceof Error ? e.message : 'Bounty creation failed');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function executeRunnerInit(session: RecoverySession) {
    const chainCfg = CHAINS_CONFIG[session.chainId];
    if (!chainCfg.delegateImpl) throw new Error('No delegate deployed on this chain');
    const pub = createPublicClient({ chain: getViemChain(session.chainId), transport: http(chainCfg.rpcUrl) });
    const runner = privateKeyToAccount(session.runnerKey);
    const runnerWallet = createWalletClient({
      account: runner,
      chain: getViemChain(session.chainId),
      transport: http(chainCfg.rpcUrl),
    });

    setTxStatus('Step 2/2: Authorizing EIP-7702 delegate & calling initializeAndCreate (unused gas sweeps back to your Smart Wallet)...');
    const currentNonce = await pub.getTransactionCount({ address: runner.address });
    const code = await pub.getCode({ address: runner.address });
    const alreadyDelegated = Boolean(code && code.toLowerCase().startsWith('0xef0100'));

    const auth = alreadyDelegated
      ? undefined
      : await runner.signAuthorization({
          chainId: session.chainId,
          contractAddress: chainCfg.delegateImpl,
          nonce: currentNonce + 1,
        });

    const data = encodeDelegateCall('initializeAndCreate' as never, [
      session.ownerSmartWallet,
      session.isOpenBounty,
      session.title,
      session.description,
      session.draftCid,
      parseEther(session.amountEth),
      true,
    ]);

    const hash = await runnerWallet.sendTransaction({
      to: runner.address,
      data: data as `0x${string}`,
      ...(auth ? { authorizationList: [auth] } : {}),
      gas: 1_500_000n,
      nonce: currentNonce,
    });

    const rec = await pub.waitForTransactionReceipt({ hash });
    if (rec.status !== 'success') throw new Error(`initializeAndCreate reverted (${hash}). Use Recovery Drawer to refund or retry.`);

    let bountyId = '?';
    for (const log of rec.logs) {
      if (log.address.toLowerCase() === chainCfg.poidhV3.toLowerCase()) {
        try {
          const dec = decodeEventLog({ abi: POIDH_V3_ABI, data: log.data, topics: log.topics });
          if (dec.eventName === 'BountyCreated') bountyId = dec.args.id.toString();
        } catch {}
      }
    }

    // Zeroize ephemeral key immediately after on-chain confirmation
    saveRecoverySession(null);
    setCreatedResult({ bountyId, proxy: runner.address, txHash: hash, chainId: session.chainId });
    setTxStatus('Confirmed on-chain! Ephemeral key zeroized; your Smart Wallet now owns the bounty & future PoidhClaimNFT.');
  }

  async function handleRefundRecovery(session: RecoverySession) {
    setIsSubmitting(true);
    setTxError(null);
    try {
      const chainCfg = CHAINS_CONFIG[session.chainId];
      const pub = createPublicClient({ chain: getViemChain(session.chainId), transport: http(chainCfg.rpcUrl) });
      const runner = privateKeyToAccount(session.runnerKey);
      const runnerWallet = createWalletClient({
        account: runner,
        chain: getViemChain(session.chainId),
        transport: http(chainCfg.rpcUrl),
      });
      const bal = await pub.getBalance({ address: runner.address });
      const fees = await pub.estimateFeesPerGas();
      const feeReserve = 25_000n * (fees.maxFeePerGas ?? 50_000_000n);
      if (bal <= feeReserve) throw new Error('Ephemeral address balance is already near 0.');
      const hash = await runnerWallet.sendTransaction({
        to: session.ownerSmartWallet,
        value: bal - feeReserve,
        gas: 21_000n,
      });
      await pub.waitForTransactionReceipt({ hash });
      saveRecoverySession(null);
      setTxStatus(`Recovered ${formatEther(bal - feeReserve)} ETH back to ${session.ownerSmartWallet} (tx: ${hash})`);
    } catch (e) {
      setTxError(e instanceof Error ? e.message : 'Refund failed');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGovernanceAction(
    proxyAddress: Address,
    fn: 'acceptClaimAndDeliverNFT' | 'submitClaimForVote' | 'resolveVoteAndDeliverNFT' | 'cancelAndWithdrawToOwner' | 'sweepNftToOwner' | 'sweepFundsToOwner',
    args: readonly unknown[],
    label: string
  ) {
    setManageNotice(null);
    if (!isConnected || !address) {
      setWalletMenuOpen(true);
      setManageNotice('Connect your owner Smart Wallet first, or export the Safe Transaction Builder JSON below.');
      return;
    }
    try {
      const hash = await writeContractAsync({
        address: proxyAddress,
        abi: DELEGATE_ABI,
        functionName: fn,
        args: args as never,
      });
      setManageNotice(`${label} submitted from Smart Wallet! Tx: ${hash}`);
    } catch (e) {
      setManageNotice(e instanceof Error ? e.message : 'Governance call failed');
    }
  }

  function downloadSafeJson(
    proxyAddress: Address,
    fn: 'acceptClaimAndDeliverNFT' | 'submitClaimForVote' | 'resolveVoteAndDeliverNFT' | 'cancelAndWithdrawToOwner',
    args: readonly unknown[],
    label: string,
    chainId: number
  ) {
    const data = encodeDelegateCall(fn, args);
    const payload = buildSafeTxBuilderJson({
      chainId,
      to: proxyAddress,
      data,
      methodLabel: label,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safe-tx-${fn}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const modeLabel = useMemo(() => {
    if (walletMode === 'contract-wallet') return 'Safe / ERC-4337';
    if (walletMode === 'eip7702-eoa') return 'EIP-7702';
    if (walletMode === 'standard-eoa') return 'EOA';
    return null;
  }, [walletMode]);

  const cleanDraftLink = draftUrl.startsWith('http') ? draftUrl : `https://poidh.xyz/d/${draftCid}`;

  return (
    <main className="container">
      {/* Top Navigation Bar */}
      <header className="topbar">
        <div className="brand">
          <BrandVaultMark />
          <span className="brand-name">SmartPOIDH</span>
        </div>

        <div className="topbar-actions">
          <div className="network-pill">
            <span className="network-dot" />
            <select
              aria-label="Select Network"
              className="network-select"
              value={selectedChainId}
              onChange={(e) => setSelectedChainId(Number(e.target.value) as SupportedChainId)}
            >
              <option value={8453}>Base</option>
              <option value={84532}>Base Sepolia</option>
              <option value={42161}>Arbitrum</option>
              <option value={1}>Ethereum</option>
            </select>
          </div>

          {isConnected && address ? (
            <button className="btn btn-ink" onClick={() => disconnect()}>
              {modeLabel && <span style={{ opacity: 0.72, fontSize: 11.5 }}>{modeLabel}</span>}
              <span className="mono">{shortAddr(address)}</span>
              <span style={{ opacity: 0.7 }}>· Disconnect</span>
            </button>
          ) : (
            <button className="btn btn-ink" onClick={() => setWalletMenuOpen((o) => !o)}>
              Connect wallet
            </button>
          )}

          {walletMenuOpen && !isConnected && (
            <div className="wallet-popover" role="dialog" aria-label="Connect Smart Wallet">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 13.5, fontWeight: 700 }}>Choose Smart Wallet</span>
                <button className="btn-ghost-link" style={{ color: 'var(--ink-muted)' }} onClick={() => setWalletMenuOpen(false)}>
                  Close
                </button>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {connectors.map((c) => (
                  <button
                    key={c.uid}
                    className="wallet-option"
                    disabled={isConnecting}
                    onClick={() => connect({ connector: c })}
                  >
                    <WalletConnectorIcon id={c.id + ' ' + c.name} />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>{c.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{connectorSubtitle(c.name)}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Editorial Hero */}
      <section className="hero">
        <div>
          <div className="eyebrow">POIDH V3  /  SAFE · ERC-4337 · EIP-7702</div>
          <h1 className="hero-title">
            Fund any bounty.
            <br />
            Own the proof.
          </h1>
          <p className="hero-lead">
            Paste a POIDH draft URL and fund it directly from Safe&#123;Wallet&#125;, Coinbase Smart Wallet, or an EIP-7702
            account. Winning <span className="mono" style={{ fontSize: 14 }}>PoidhClaimNFT</span>s deliver straight to your vault.
          </p>
          <div className="trust-row">
            <span className="trust-item">
              <span className="trust-dot" />
              Unmodified PoidhV3
            </span>
            <span className="trust-item">
              <span className="trust-dot" />
              Zero persistent keys
            </span>
            <span className="trust-item">
              <span className="trust-dot" />
              Atomic NFT delivery
            </span>
          </div>
        </div>

        <HeroVaultIllustration />
      </section>

      {/* Crash-Safe Session Recovery Banner */}
      {recovery && (
        <div
          className="card"
          style={{
            marginBottom: 20,
            background: 'var(--amber-soft)',
            borderColor: '#f59e0b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 13.5 }}>
            <strong>Interrupted Creation Session Detected</strong> — Ephemeral proxy{' '}
            <span className="mono">{shortAddr(recovery.runnerAddress)}</span> ({recovery.amountEth} ETH) prepared for{' '}
            <span className="mono">{shortAddr(recovery.ownerSmartWallet)}</span>.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" disabled={isSubmitting} onClick={() => executeRunnerInit(recovery)}>
              Retry creation
            </button>
            <button className="btn btn-danger" disabled={isSubmitting} onClick={() => handleRefundRecovery(recovery)}>
              Refund 100% ETH
            </button>
          </div>
        </div>
      )}

      {/* Editorial Underlined Tabs */}
      <nav className="tabs-bar" aria-label="Workspace Navigation">
        <div className="tabs-list">
          <button
            className={`tab-btn ${activeTab === 'create' ? 'active' : ''}`}
            onClick={() => setActiveTab('create')}
          >
            New bounty
          </button>
          <button
            className={`tab-btn ${activeTab === 'manage' ? 'active' : ''}`}
            onClick={() => setActiveTab('manage')}
          >
            Manage &amp; claims
          </button>
          <button
            className={`tab-btn ${activeTab === 'proof' ? 'active' : ''}`}
            onClick={() => setActiveTab('proof')}
          >
            Onchain proof
            <span className="tab-badge">
              {onchainProof.foundryForkTests.passed}/{onchainProof.foundryForkTests.passed}
            </span>
          </button>
        </div>

        <a
          href="https://poidh.xyz/base/bounty/1608"
          target="_blank"
          rel="noreferrer"
          style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-muted)' }}
        >
          POIDH Base Bounty #1608 ↗
        </a>
      </nav>

      {/* TAB 1: NEW BOUNTY (EDITORIAL READ-FIRST SHEET) */}
      {activeTab === 'create' && (
        <>
          <section className="workspace-sheet">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <label htmlFor="draft-url-input" style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>
                Draft link
              </label>
              <button
                className="btn-ghost-link"
                onClick={() => {
                  setDraftUrl(DEFAULT_DRAFT_URL);
                  loadDraft(DEFAULT_DRAFT_URL);
                }}
              >
                Use #1608 example
              </button>
            </div>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                id="draft-url-input"
                className="input mono"
                style={{ flex: '1 1 320px', fontSize: 13 }}
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="https://poidh.xyz/d/bafkreib..."
              />
              <button className="btn btn-accent" style={{ padding: '11px 20px' }} disabled={draftLoading} onClick={() => loadDraft(draftUrl)}>
                {draftLoading ? 'Loading…' : 'Load draft →'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                Paste any draft from{' '}
                <a href="https://poidh.xyz/ideas" target="_blank" rel="noreferrer">
                  poidh.xyz/ideas ↗
                </a>
                :
              </span>
              {recentDrafts.slice(0, 4).map((d) => (
                <button
                  key={d.cid}
                  className="pill"
                  style={{ cursor: 'pointer', fontSize: 11.5 }}
                  onClick={() => {
                    setDraftUrl(d.url);
                    loadDraft(d.url);
                  }}
                >
                  {d.title.length > 28 ? `${d.title.slice(0, 28)}…` : d.title}
                </button>
              ))}
            </div>

            {draftError && (
              <div className="pill pill-coral" style={{ marginTop: 12 }}>
                {draftError}
              </div>
            )}

            {/* Read-First Editorial Preview */}
            <div className="draft-preview">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                <div className="mono" style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: '0.08em', color: 'var(--ink-muted)' }}>
                  CID VERIFIED  /  {cfg.name.toUpperCase()}  /  {isOpenBounty ? 'OPEN MULTIPLAYER' : 'SOLO BOUNTY'}
                </div>
                <button
                  className="btn-ghost-link"
                  style={{ color: 'var(--ink-secondary)' }}
                  onClick={() => setEditingDraft((e) => !e)}
                >
                  {editingDraft ? 'Done editing' : 'Edit details'}
                </button>
              </div>

              {!editingDraft ? (
                <>
                  <h2 style={{ margin: '0 0 8px', fontSize: 21, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--ink)' }}>
                    {title || 'Untitled POIDH Bounty'}
                  </h2>
                  <div className="draft-quote">
                    {description || 'Loading full draft description from IPFS…'}
                  </div>
                </>
              ) : (
                <div style={{ display: 'grid', gap: 12, margin: '12px 0 18px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Bounty Title</label>
                    <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Description</label>
                    <textarea className="textarea" rows={6} value={description} onChange={(e) => setDescription(e.target.value)} />
                  </div>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <div style={{ width: 180 }}>
                      <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Reward (ETH, min 0.001)</label>
                      <input className="input mono" value={amountEth} onChange={(e) => setAmountEth(e.target.value)} />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Bounty Mode</label>
                      <div className="segmented">
                        <button type="button" className={`seg-btn ${!isOpenBounty ? 'active' : ''}`} onClick={() => setIsOpenBounty(false)}>
                          Solo · Direct Accept
                        </button>
                        <button type="button" className={`seg-btn ${isOpenBounty ? 'active' : ''}`} onClick={() => setIsOpenBounty(true)}>
                          Open · Weighted Vote
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {txStatus && (
                <div className="pill pill-cobalt" style={{ display: 'flex', marginBottom: 12, padding: '10px 14px', borderRadius: 10 }}>
                  {txStatus}
                </div>
              )}
              {txError && (
                <div className="pill pill-coral" style={{ display: 'flex', marginBottom: 12, padding: '10px 14px', borderRadius: 10 }}>
                  {txError}
                </div>
              )}
              {createdResult && (
                <div className="card" style={{ background: 'var(--emerald-soft)', borderColor: '#b7ebd0', marginBottom: 14, padding: 14 }}>
                  <strong>Bounty #{createdResult.bountyId} Created on {CHAINS_CONFIG[createdResult.chainId].name}</strong>
                  <div className="mono" style={{ fontSize: 12.5, marginTop: 6 }}>
                    Proxy: {createdResult.proxy} ·{' '}
                    <a href={`${CHAINS_CONFIG[createdResult.chainId].explorer}/tx/${createdResult.txHash}`} target="_blank" rel="noreferrer">
                      View Transaction ↗
                    </a>
                  </div>
                </div>
              )}

              {/* Bottom Action Bar */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 14,
                  paddingTop: 14,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontSize: 19, fontWeight: 700, color: 'var(--ink)' }}>
                      {amountEth || '0.001'} ETH
                    </span>
                    <div className="segmented" aria-label="Bounty Type Toggle">
                      <button type="button" className={`seg-btn ${!isOpenBounty ? 'active' : ''}`} onClick={() => setIsOpenBounty(false)}>
                        Solo
                      </button>
                      <button type="button" className={`seg-btn ${isOpenBounty ? 'active' : ''}`} onClick={() => setIsOpenBounty(true)}>
                        Open
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                    Title and description commit onchain. Winning Claim NFT lands in your Smart Wallet.
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <a href={cleanDraftLink} target="_blank" rel="noreferrer" style={{ fontSize: 13.5, fontWeight: 600 }}>
                    Original draft ↗
                  </a>
                  <button
                    className="btn btn-accent"
                    style={{ padding: '11px 22px', fontSize: 14.5 }}
                    disabled={isSubmitting}
                    onClick={handleCreateBounty}
                  >
                    {!isConnected
                      ? 'Connect wallet to fund'
                      : isSubmitting
                        ? 'Executing…'
                        : `Fund ${amountEth || '0.001'} ETH bounty →`}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Quiet 3-Step Architecture Strip */}
          <section className="arch-strip" aria-label="How SmartPOIDH Works">
            <div className="arch-step">
              <div className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', marginBottom: 4 }}>
                01 · EPHEMERAL 7702 PROXY
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>Bypass tx.origin safely</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                Your Smart Wallet funds a single-use EIP-7702 proxy that satisfies <span className="mono">msg.sender == tx.origin</span>, then zeroizes its key.
              </div>
            </div>
            <div className="arch-step">
              <div className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--cobalt)', marginBottom: 4 }}>
                02 · UNMODIFIED POIDHV3
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>Zero protocol changes</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                Bounties live on canonical <a href={`${cfg.explorer}/address/${cfg.poidhV3}`} target="_blank" rel="noreferrer" className="mono">PoidhV3 ↗</a> and register in <span className="mono">PoidhDirectory</span>.
              </div>
            </div>
            <div className="arch-step">
              <div className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--emerald)', marginBottom: 4 }}>
                03 · SMART WALLET OWNERSHIP
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 4 }}>Atomic NFT delivery</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                Approve winners, resolve votes, or cancel directly from your Safe or Coinbase Smart Wallet—no intermediary keys.
              </div>
            </div>
          </section>
        </>
      )}

      {/* TAB 2: MANAGE BOUNTY & CONFIRM WINNER */}
      {activeTab === 'manage' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {ownerRecords.length > 0 && (
            <section className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Your Smart Wallet Bounties</h2>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {ownerRecords.map((r) => (
                  <button
                    key={r.bountyId.toString()}
                    className="btn"
                    onClick={() => {
                      setInspectChainId(selectedChainId);
                      setInspectBountyId(r.bountyId.toString());
                      inspectBounty(selectedChainId, r.bountyId.toString());
                    }}
                  >
                    Bounty #{r.bountyId.toString()} ({r.isOpenBounty ? 'Open' : 'Solo'}) · {shortAddr(r.proxy)}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="workspace-sheet">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Inspect &amp; Manage POIDH Bounty</h2>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="pill pill-emerald"
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setInspectChainId(84532);
                    setInspectBountyId('0');
                    inspectBounty(84532, '0');
                  }}
                >
                  Load Verified Safe E2E (#0 Sepolia)
                </button>
                <button
                  className="pill pill-cobalt"
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setInspectChainId(8453);
                    setInspectBountyId('1608');
                    inspectBounty(8453, '1608');
                  }}
                >
                  Load POIDH Base #1608
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
              <select
                className="select"
                style={{ width: 'auto', minWidth: 180 }}
                value={inspectChainId}
                onChange={(e) => setInspectChainId(Number(e.target.value) as SupportedChainId)}
              >
                <option value={84532}>Base Sepolia (Live E2E)</option>
                <option value={8453}>Base Mainnet</option>
                <option value={42161}>Arbitrum One</option>
                <option value={1}>Ethereum Mainnet</option>
              </select>
              <input
                className="input mono"
                style={{ width: 150 }}
                value={inspectBountyId}
                onChange={(e) => setInspectBountyId(e.target.value)}
                placeholder="Bounty ID"
              />
              <button className="btn btn-ink" style={{ borderRadius: 10 }} disabled={bountyLoading} onClick={() => inspectBounty(inspectChainId, inspectBountyId)}>
                {bountyLoading ? 'Inspecting…' : 'Inspect bounty'}
              </button>
            </div>

            {bountyError && <div className="pill pill-coral">{bountyError}</div>}
            {manageNotice && <div className="pill pill-cobalt" style={{ marginBottom: 12 }}>{manageNotice}</div>}

            {bountyView && (
              <div style={{ display: 'grid', gap: 16 }}>
                <div style={{ padding: 18, borderRadius: 14, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 17 }}>
                      #{bountyView.frontendId} · {bountyView.title}
                    </strong>
                    <span className="pill pill-emerald mono">{bountyView.amountEth} ETH</span>
                  </div>
                  <p style={{ margin: '10px 0', fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                    {bountyView.description.slice(0, 420)}
                    {bountyView.description.length > 420 ? '…' : ''}
                  </p>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--ink-muted)' }} className="mono">
                    <span>OnChainId: {bountyView.onChainId}</span>
                    <span>Proxy: {bountyView.proxyAddress ? shortAddr(bountyView.proxyAddress) : 'Direct EOA'}</span>
                    <span>Owner: {bountyView.smartWalletOwner ? shortAddr(bountyView.smartWalletOwner) : shortAddr(bountyView.issuer)}</span>
                    <span>Winner: {bountyView.acceptedClaimId === '0' ? 'Pending' : `#${bountyView.acceptedClaimId}`}</span>
                  </div>

                  {bountyView.proxyAddress && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                      <button
                        className="btn btn-danger"
                        onClick={() =>
                          handleGovernanceAction(
                            bountyView.proxyAddress!,
                            'cancelAndWithdrawToOwner',
                            [BigInt(bountyView.onChainId), bountyView.isMultiplayer],
                            'Cancel & Refund to Smart Wallet'
                          )
                        }
                      >
                        Cancel &amp; Refund
                      </button>
                      <button
                        className="btn"
                        onClick={() =>
                          handleGovernanceAction(
                            bountyView.proxyAddress!,
                            'sweepFundsToOwner',
                            [],
                            'Sweep Residual ETH to Smart Wallet'
                          )
                        }
                      >
                        Sweep Residual ETH
                      </button>
                      <button
                        className="btn"
                        onClick={() =>
                          downloadSafeJson(
                            bountyView.proxyAddress!,
                            'cancelAndWithdrawToOwner',
                            [BigInt(bountyView.onChainId), bountyView.isMultiplayer],
                            'Cancel & Refund to Smart Wallet',
                            bountyView.chainId
                          )
                        }
                      >
                        Export Safe JSON
                      </button>
                    </div>
                  )}
                </div>

                <h3 style={{ margin: '4px 0 0', fontSize: 15 }}>Submitted Claims ({bountyView.claims.length})</h3>
                <div className="grid-2">
                  {bountyView.claims.map((c) => (
                    <div key={c.claimId} className="card" style={{ padding: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <strong>
                          Claim #{c.claimId} · {c.title}
                        </strong>
                        {c.accepted ? <span className="pill pill-emerald">Accepted Winner</span> : <span className="pill">Pending</span>}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 8 }} className="mono">
                        Claimant: {shortAddr(c.issuer)}
                        <br />
                        NFT ownerOf({c.claimId}): <strong>{shortAddr(c.nftOwner)}</strong>
                      </div>
                      <p style={{ fontSize: 13, margin: '0 0 12px', color: 'var(--ink-secondary)', wordBreak: 'break-word', lineHeight: 1.5 }}>
                        {c.description.slice(0, 220)}
                      </p>

                      {bountyView.proxyAddress && !c.accepted && (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {!bountyView.isMultiplayer ? (
                            <button
                              className="btn btn-emerald"
                              onClick={() =>
                                handleGovernanceAction(
                                  bountyView.proxyAddress!,
                                  'acceptClaimAndDeliverNFT',
                                  [BigInt(bountyView.onChainId), BigInt(c.claimId)],
                                  `Accept Claim #${c.claimId} & Deliver NFT`
                                )
                              }
                            >
                              Confirm Winner &amp; Deliver NFT
                            </button>
                          ) : (
                            <>
                              <button
                                className="btn btn-primary"
                                onClick={() =>
                                  handleGovernanceAction(
                                    bountyView.proxyAddress!,
                                    'submitClaimForVote',
                                    [BigInt(bountyView.onChainId), BigInt(c.claimId)],
                                    `Submit Claim #${c.claimId} for Vote`
                                  )
                                }
                              >
                                Submit for Vote
                              </button>
                              <button
                                className="btn btn-emerald"
                                onClick={() =>
                                  handleGovernanceAction(
                                    bountyView.proxyAddress!,
                                    'resolveVoteAndDeliverNFT',
                                    [BigInt(bountyView.onChainId), BigInt(c.claimId)],
                                    `Resolve Vote & Deliver NFT #${c.claimId}`
                                  )
                                }
                              >
                                Resolve Vote &amp; Deliver NFT
                              </button>
                            </>
                          )}
                          <button
                            className="btn"
                            onClick={() =>
                              downloadSafeJson(
                                bountyView.proxyAddress!,
                                'acceptClaimAndDeliverNFT',
                                [BigInt(bountyView.onChainId), BigInt(c.claimId)],
                                `Accept Claim #${c.claimId} & Deliver NFT`,
                                bountyView.chainId
                              )
                            }
                          >
                            Safe JSON
                          </button>
                        </div>
                      )}

                      {bountyView.proxyAddress && c.accepted && c.nftOwner?.toLowerCase() === bountyView.proxyAddress.toLowerCase() && (
                        <button
                          className="btn btn-primary"
                          onClick={() =>
                            handleGovernanceAction(
                              bountyView.proxyAddress!,
                              'sweepNftToOwner',
                              [BigInt(c.claimId)],
                              `Sweep Claim NFT #${c.claimId} to Smart Wallet`
                            )
                          }
                        >
                          Sweep NFT #{c.claimId} to Smart Wallet
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: VERIFIED ON-CHAIN PROOF */}
      {activeTab === 'proof' && (
        <div className="grid-2">
          <section className="card">
            <h2 style={{ margin: '0 0 14px', fontSize: 17 }}>Base Mainnet Production Contracts (8453)</h2>
            <div style={{ display: 'grid', gap: 10, fontSize: 12.5 }} className="mono">
              {[
                ['PoidhSmartWalletDirectory', onchainProof.baseMainnet.directory],
                ['Poidh7702Delegate', onchainProof.baseMainnet.delegateImpl],
                ['Canonical SafeProxy v1.3.0', onchainProof.baseMainnet.safeProxy],
                ['Unmodified PoidhV3', onchainProof.baseMainnet.poidhV3],
                ['PoidhClaimNFT', onchainProof.baseMainnet.poidhNft],
              ].map(([name, addr]) => (
                <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 12px', borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <strong style={{ color: 'var(--ink)' }}>{name}</strong>
                  <a href={`https://basescan.org/address/${addr}`} target="_blank" rel="noreferrer">
                    {shortAddr(addr)} ↗
                  </a>
                </div>
              ))}
            </div>

            <h3 style={{ margin: '20px 0 8px', fontSize: 15 }}>Foundry Base Mainnet Fork Suite</h3>
            <div className="pill pill-emerald" style={{ marginBottom: 10 }}>
              {onchainProof.foundryForkTests.passed} passed · {onchainProof.foundryForkTests.failed} failed
            </div>
            <pre style={{ margin: 0, padding: 12, borderRadius: 10, background: 'var(--surface-inset)', fontSize: 12, overflowX: 'auto' }}>
              {onchainProof.foundryForkTests.command}
            </pre>
          </section>

          <section className="card">
            <h2 style={{ margin: '0 0 10px', fontSize: 17 }}>Verified Safe + EIP-7702 E2E Lifecycle (84532)</h2>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
              Full 6-tx public lifecycle from #1608 draft <strong>&ldquo;{onchainProof.baseSepoliaE2E.draftTitle}&rdquo;</strong> to{' '}
              <span className="mono">PoidhClaimNFT.ownerOf(1) == SafeProxy</span>:
            </p>
            <div style={{ display: 'grid', gap: 8, fontSize: 12.5 }} className="mono">
              {[
                ['1. Deploy Canonical SafeProxy', onchainProof.baseSepoliaE2E.txs.deploySafe],
                ['2. Safe Funds Ephemeral 7702 Proxy', onchainProof.baseSepoliaE2E.txs.safeFundRunner],
                ['3. EIP-7702 Type-4 BountyCreated', onchainProof.baseSepoliaE2E.txs.eip7702CreateBounty],
                ['4. Claimant Submits Claim #1', onchainProof.baseSepoliaE2E.txs.submitClaim],
                ['5. Safe.execTransaction -> Deliver NFT', onchainProof.baseSepoliaE2E.txs.safeAcceptAndDeliverNft],
                ['6. Claimant Withdraws Payout', onchainProof.baseSepoliaE2E.txs.withdrawPayout],
              ].map(([label, hash]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 12px', borderRadius: 10, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <span>{label}</span>
                  <a href={`https://sepolia.basescan.org/tx/${hash}`} target="_blank" rel="noreferrer">
                    {shortAddr(hash)} ↗
                  </a>
                </div>
              ))}
            </div>
            <div className="pill pill-emerald" style={{ marginTop: 14, display: 'flex' }}>
              Verified Final NFT Owner: <span className="mono">{onchainProof.baseSepoliaE2E.nftOwnerAfterAccept}</span>
            </div>
          </section>
        </div>
      )}

      {/* Footer */}
      <footer
        style={{
          marginTop: 32,
          paddingTop: 18,
          borderTop: '1px solid var(--border)',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 14,
          justifyContent: 'space-between',
          fontSize: 13,
          color: 'var(--ink-muted)',
        }}
      >
        <div>
          Built for{' '}
          <a href="https://poidh.xyz/base/bounty/1608" target="_blank" rel="noreferrer">
            POIDH Base Bounty #1608
          </a>{' '}
          · MIT Open Source
        </div>
        <div style={{ display: 'flex', gap: 16 }}>
          <a href="https://github.com/TranDuy-eth/poidh-smart-wallet" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
          <a href="https://poidh.xyz/ideas" target="_blank" rel="noreferrer">
            POIDH Ideas ↗
          </a>
          <a href="https://docs.poidh.xyz" target="_blank" rel="noreferrer">
            POIDH Docs ↗
          </a>
        </div>
      </footer>
    </main>
  );
}
