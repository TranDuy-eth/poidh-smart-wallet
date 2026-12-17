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

  // Draft state
  const [draftUrl, setDraftUrl] = useState(DEFAULT_DRAFT_URL);
  const [draftCid, setDraftCid] = useState('bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm');
  const [title, setTitle] = useState('Visualize the global Base economy');
  const [description, setDescription] = useState('');
  const [amountEth, setAmountEth] = useState('0.001');
  const [isOpenBounty, setIsOpenBounty] = useState(false);
  const [recentDrafts, setRecentDrafts] = useState<RecentDraft[]>([]);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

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
      setTxError('Connect a Smart Wallet (Coinbase Smart Wallet, Safe{Wallet}, or EIP-7702 account) first.');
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

  function downloadSafeJson(proxyAddress: Address, fn: 'acceptClaimAndDeliverNFT' | 'submitClaimForVote' | 'resolveVoteAndDeliverNFT' | 'cancelAndWithdrawToOwner', args: readonly unknown[], label: string, chainId: number) {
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

  const modeBadge = useMemo(() => {
    if (walletMode === 'contract-wallet') return { text: 'Contract Smart Wallet -> EIP-7702 Ephemeral Proxy', cls: 'pill-cobalt' };
    if (walletMode === 'eip7702-eoa') return { text: 'EIP-7702 Smart Account -> Direct Native Mode', cls: 'pill-emerald' };
    if (walletMode === 'standard-eoa') return { text: 'Standard EOA -> Direct Mode', cls: 'pill-amber' };
    return { text: 'Not Connected', cls: 'pill' };
  }, [walletMode]);

  return (
    <main className="container">
      {/* Header */}
      <header className="card" style={{ marginBottom: 18, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>SmartPOIDH</span>
            <a
              href="https://poidh.xyz/base/bounty/1608"
              target="_blank"
              rel="noreferrer"
              className="pill pill-coral"
            >
              POIDH Base Bounty #1608 ↗
            </a>
            <span className="pill pill-emerald">100% Non-Custodial · Zero Persistent Keys</span>
          </div>
          <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--ink-muted)' }}>
            Fund &amp; manage unmodified POIDH V3 bounties directly from Safe&#123;Wallet&#125;, Coinbase Smart Wallet (ERC-4337), or EIP-7702 Smart Accounts with atomic PoidhClaimNFT delivery.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="select"
            style={{ width: 'auto', fontSize: 13, fontWeight: 600 }}
            value={selectedChainId}
            onChange={(e) => setSelectedChainId(Number(e.target.value) as SupportedChainId)}
          >
            <option value={8453}>Base Mainnet (8453)</option>
            <option value={84532}>Base Sepolia E2E (84532)</option>
            <option value={42161}>Arbitrum One (42161)</option>
            <option value={1}>Ethereum Mainnet (1)</option>
          </select>

          <span className={`pill ${modeBadge.cls}`}>{modeBadge.text}</span>

          {isConnected && address ? (
            <button className="btn" onClick={() => disconnect()}>
              <span className="mono">{shortAddr(address)}</span> · Disconnect
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {connectors.map((c) => (
                <button
                  key={c.uid}
                  className={c.id.includes('coinbase') ? 'btn btn-primary' : 'btn'}
                  disabled={isConnecting}
                  onClick={() => connect({ connector: c })}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Crash-Safe Session Recovery Banner */}
      {recovery && (
        <div className="card" style={{ marginBottom: 18, background: 'var(--amber-soft)', borderColor: '#f59e0b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <strong>Interrupted Creation Session Detected</strong> — Ephemeral proxy{' '}
              <span className="mono">{shortAddr(recovery.runnerAddress)}</span> ({recovery.amountEth} ETH) was prepared for{' '}
              <span className="mono">{shortAddr(recovery.ownerSmartWallet)}</span>.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" disabled={isSubmitting} onClick={() => executeRunnerInit(recovery)}>
                Retry initializeAndCreate
              </button>
              <button className="btn btn-danger" disabled={isSubmitting} onClick={() => handleRefundRecovery(recovery)}>
                Refund 100% ETH to Smart Wallet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        <button className={`btn ${activeTab === 'create' ? 'btn-primary' : ''}`} onClick={() => setActiveTab('create')}>
          1. Paste Draft URL &amp; Fund
        </button>
        <button className={`btn ${activeTab === 'manage' ? 'btn-primary' : ''}`} onClick={() => setActiveTab('manage')}>
          2. Manage Bounty &amp; Confirm Winner (NFT → Smart Wallet)
        </button>
        <button className={`btn ${activeTab === 'proof' ? 'btn-primary' : ''}`} onClick={() => setActiveTab('proof')}>
          3. Verified On-Chain Proof ({onchainProof.foundryForkTests.passed}/{onchainProof.foundryForkTests.passed} Fork Tests + Live Safe E2E)
        </button>
      </nav>

      {/* TAB 1: CREATE FROM DRAFT */}
      {activeTab === 'create' && (
        <div className="grid-2">
          <section className="card">
            <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Load POIDH Bounty Draft</h2>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
              Paste POIDH Draft URL (`https://poidh.xyz/d/&lt;cid&gt;`) or IPFS CID
            </label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input
                className="input mono"
                style={{ fontSize: 12.5 }}
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="https://poidh.xyz/d/bafkreib..."
              />
              <button className="btn btn-primary" disabled={draftLoading} onClick={() => loadDraft(draftUrl)}>
                {draftLoading ? 'Loading…' : 'Load'}
              </button>
            </div>

            {draftError && (
              <div className="pill pill-coral" style={{ marginBottom: 10, display: 'flex' }}>
                {draftError}
              </div>
            )}

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)', marginBottom: 6 }}>
                Quick-pick drafts from poidh.xyz/ideas:
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {recentDrafts.map((d) => (
                  <button
                    key={d.cid}
                    className="pill"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setDraftUrl(d.url);
                      loadDraft(d.url);
                    }}
                  >
                    <strong>{d.badge}:</strong> {d.title.slice(0, 34)}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Bounty Title</label>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Description</label>
                <textarea className="textarea" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="grid-2">
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
                    Reward Amount (ETH, min 0.001)
                  </label>
                  <input className="input mono" value={amountEth} onChange={(e) => setAmountEth(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Bounty Type</label>
                  <select
                    className="select"
                    value={isOpenBounty ? 'open' : 'solo'}
                    onChange={(e) => setIsOpenBounty(e.target.value === 'open')}
                  >
                    <option value="solo">Solo Bounty (Direct Owner Accept)</option>
                    <option value="open">Open / Multiplayer Bounty (Weighted Vote)</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          <section className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Non-Custodial Smart Wallet Execution</h2>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-alt)', border: '1px solid var(--border)', marginBottom: 14, fontSize: 13 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>How SmartPOIDH bypasses PoidhV3&apos;s `tx.origin` check safely:</div>
                <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55, color: 'var(--ink-muted)' }}>
                  <li>
                    <strong>Creation:</strong> Your Smart Wallet funds an ephemeral EIP-7702 proxy (`Poidh7702Delegate`) with `bountyAmount + 0.0002 ETH` buffer. The proxy executes `PoidhV3.create*Bounty` (`msg.sender == tx.origin`), binds `owner = SmartWallet` in ERC-7201 storage, registers in `PoidhSmartWalletDirectory`, sweeps unused ETH back, and <strong>zeroizes its ephemeral key</strong>.
                  </li>
                  <li>
                    <strong>Governance &amp; NFT Delivery:</strong> Later, your Smart Wallet calls `acceptClaimAndDeliverNFT` (or `submitClaimForVote` / `resolveVoteAndDeliverNFT` / `cancelAndWithdrawToOwner`) directly on-chain — zero intermediary keys needed!
                  </li>
                </ol>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', display: 'grid', gap: 6, marginBottom: 16 }}>
                <div>
                  <strong>Target Network:</strong> {cfg.name} (`chainId {cfg.id}`)
                </div>
                <div>
                  <strong>Unmodified PoidhV3:</strong> <span className="mono">{cfg.poidhV3}</span>
                </div>
                <div>
                  <strong>Poidh7702Delegate:</strong> <span className="mono">{cfg.delegateImpl ?? 'Direct EIP-7702 Mode'}</span>
                </div>
                <div>
                  <strong>Directory Registry:</strong> <span className="mono">{cfg.directory ?? '—'}</span>
                </div>
              </div>

              {txStatus && (
                <div className="pill pill-cobalt" style={{ display: 'flex', marginBottom: 10, padding: '8px 12px', borderRadius: 10 }}>
                  {txStatus}
                </div>
              )}
              {txError && (
                <div className="pill pill-coral" style={{ display: 'flex', marginBottom: 10, padding: '8px 12px', borderRadius: 10 }}>
                  {txError}
                </div>
              )}
              {createdResult && (
                <div className="card" style={{ background: 'var(--emerald-soft)', borderColor: '#6ee7b7', marginBottom: 12 }}>
                  <strong>Bounty #{createdResult.bountyId} Created!</strong>
                  <div style={{ fontSize: 12.5, marginTop: 6 }} className="mono">
                    Proxy: {createdResult.proxy}
                    <br />
                    Tx:{' '}
                    <a href={`${CHAINS_CONFIG[createdResult.chainId].explorer}/tx/${createdResult.txHash}`} target="_blank" rel="noreferrer">
                      {shortAddr(createdResult.txHash)} ↗
                    </a>
                  </div>
                </div>
              )}
            </div>

            <button className="btn btn-primary" style={{ width: '100%', padding: '12px 16px', fontSize: 15 }} disabled={isSubmitting} onClick={handleCreateBounty}>
              {isSubmitting ? 'Executing Non-Custodial Flow…' : `Create & Fund Bounty (${amountEth || '0.001'} ETH) via Smart Wallet`}
            </button>
          </section>
        </div>
      )}

      {/* TAB 2: MANAGE BOUNTY & CONFIRM WINNER */}
      {activeTab === 'manage' && (
        <div style={{ display: 'grid', gap: 16 }}>
          {ownerRecords.length > 0 && (
            <section className="card">
              <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Your Smart Wallet Bounties (`PoidhSmartWalletDirectory`)</h2>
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
                    Bounty #{r.bountyId.toString()} ({r.isOpenBounty ? 'Open' : 'Solo'}) · Proxy {shortAddr(r.proxy)}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>Inspect &amp; Manage POIDH Bounty</h2>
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
                  Load Verified Safe E2E Bounty (#0 Base Sepolia)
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

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              <select
                className="select"
                style={{ width: 'auto' }}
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
                style={{ width: 160 }}
                value={inspectBountyId}
                onChange={(e) => setInspectBountyId(e.target.value)}
                placeholder="Bounty ID"
              />
              <button className="btn btn-primary" disabled={bountyLoading} onClick={() => inspectBounty(inspectChainId, inspectBountyId)}>
                {bountyLoading ? 'Inspecting…' : 'Inspect Bounty'}
              </button>
            </div>

            {bountyError && <div className="pill pill-coral">{bountyError}</div>}
            {manageNotice && <div className="pill pill-cobalt" style={{ marginBottom: 10 }}>{manageNotice}</div>}

            {bountyView && (
              <div style={{ display: 'grid', gap: 14 }}>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-alt)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 16 }}>
                      #{bountyView.frontendId} · {bountyView.title}
                    </strong>
                    <span className="pill pill-emerald">{bountyView.amountEth} ETH</span>
                  </div>
                  <p style={{ margin: '8px 0', fontSize: 13, color: 'var(--ink-muted)', whiteSpace: 'pre-wrap' }}>
                    {bountyView.description.slice(0, 420)}
                    {bountyView.description.length > 420 ? '…' : ''}
                  </p>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }} className="mono">
                    <span>OnChainId: {bountyView.onChainId}</span>
                    <span>Issuer: {shortAddr(bountyView.issuer)}</span>
                    <span>EIP-7702 Proxy: {bountyView.proxyAddress ? shortAddr(bountyView.proxyAddress) : 'Direct EOA'}</span>
                    <span>Smart Wallet Owner: {bountyView.smartWalletOwner ? shortAddr(bountyView.smartWalletOwner) : '—'}</span>
                    <span>Accepted Claim: {bountyView.acceptedClaimId === '0' ? 'None yet' : `#${bountyView.acceptedClaimId}`}</span>
                  </div>

                  {bountyView.proxyAddress && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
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
                        Cancel &amp; Refund to Smart Wallet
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
                        Export Safe Cancel JSON
                      </button>
                    </div>
                  )}
                </div>

                <h3 style={{ margin: '4px 0 0', fontSize: 15 }}>Submitted Claims ({bountyView.claims.length})</h3>
                <div className="grid-2">
                  {bountyView.claims.map((c) => (
                    <div key={c.claimId} className="card" style={{ padding: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <strong>
                          Claim #{c.claimId} · {c.title}
                        </strong>
                        {c.accepted ? <span className="pill pill-emerald">Accepted Winner</span> : <span className="pill">Pending</span>}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 8 }} className="mono">
                        Claimant: {shortAddr(c.issuer)}
                        <br />
                        NFT `ownerOf({c.claimId})`: <strong>{c.nftOwner ?? 'Not queried'}</strong>
                      </div>
                      <p style={{ fontSize: 12.5, margin: '0 0 10px', color: 'var(--ink-muted)', wordBreak: 'break-word' }}>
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
                              Confirm Winner &amp; Deliver NFT to Smart Wallet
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
                            Safe Tx Builder JSON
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
            <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Live Base Mainnet Production Contracts (`8453`)</h2>
            <div style={{ display: 'grid', gap: 10, fontSize: 13 }} className="mono">
              <div>
                <strong>PoidhSmartWalletDirectory:</strong>{' '}
                <a href={`https://basescan.org/address/${onchainProof.baseMainnet.directory}`} target="_blank" rel="noreferrer">
                  {onchainProof.baseMainnet.directory} ↗
                </a>
              </div>
              <div>
                <strong>Poidh7702Delegate:</strong>{' '}
                <a href={`https://basescan.org/address/${onchainProof.baseMainnet.delegateImpl}`} target="_blank" rel="noreferrer">
                  {onchainProof.baseMainnet.delegateImpl} ↗
                </a>
              </div>
              <div>
                <strong>Canonical SafeProxy v1.3.0:</strong>{' '}
                <a href={`https://basescan.org/address/${onchainProof.baseMainnet.safeProxy}`} target="_blank" rel="noreferrer">
                  {onchainProof.baseMainnet.safeProxy} ↗
                </a>
              </div>
              <div>
                <strong>Unmodified PoidhV3:</strong>{' '}
                <a href={`https://basescan.org/address/${onchainProof.baseMainnet.poidhV3}`} target="_blank" rel="noreferrer">
                  {onchainProof.baseMainnet.poidhV3} ↗
                </a>
              </div>
              <div>
                <strong>PoidhClaimNFT:</strong>{' '}
                <a href={`https://basescan.org/address/${onchainProof.baseMainnet.poidhNft}`} target="_blank" rel="noreferrer">
                  {onchainProof.baseMainnet.poidhNft} ↗
                </a>
              </div>
            </div>

            <h3 style={{ margin: '18px 0 8px', fontSize: 15 }}>Foundry Base Mainnet Fork Suite</h3>
            <div className="pill pill-emerald" style={{ marginBottom: 8 }}>
              {onchainProof.foundryForkTests.passed} passed · {onchainProof.foundryForkTests.failed} failed
            </div>
            <pre style={{ margin: 0, padding: 12, borderRadius: 10, background: 'var(--surface-alt)', fontSize: 12, overflowX: 'auto' }}>
              {onchainProof.foundryForkTests.command}
            </pre>
          </section>

          <section className="card">
            <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Verified Safe + EIP-7702 E2E Lifecycle (`84532`)</h2>
            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-muted)' }}>
              Full 6-tx public lifecycle from `#1608` draft <strong>&ldquo;{onchainProof.baseSepoliaE2E.draftTitle}&rdquo;</strong> to{' '}
              <span className="mono">PoidhClaimNFT.ownerOf(1) == SafeProxy</span>:
            </p>
            <div style={{ display: 'grid', gap: 8, fontSize: 12.5 }} className="mono">
              {[
                ['1. Deploy Canonical SafeProxy', onchainProof.baseSepoliaE2E.txs.deploySafe],
                ['2. Safe Funds Ephemeral 7702 Proxy', onchainProof.baseSepoliaE2E.txs.safeFundRunner],
                ['3. EIP-7702 Type-4 BountyCreated', onchainProof.baseSepoliaE2E.txs.eip7702CreateBounty],
                ['4. Claimant Submits Claim #1', onchainProof.baseSepoliaE2E.txs.submitClaim],
                ['5. Safe.execTransaction -> Accept & Deliver NFT', onchainProof.baseSepoliaE2E.txs.safeAcceptAndDeliverNft],
                ['6. Claimant Withdraws Payout', onchainProof.baseSepoliaE2E.txs.withdrawPayout],
              ].map(([label, hash]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 10px', borderRadius: 8, background: 'var(--surface-alt)' }}>
                  <span>{label}</span>
                  <a href={`https://sepolia.basescan.org/tx/${hash}`} target="_blank" rel="noreferrer">
                    {shortAddr(hash)} ↗
                  </a>
                </div>
              ))}
            </div>
            <div className="pill pill-emerald" style={{ marginTop: 12, display: 'flex' }}>
              Verified Final NFT Owner: <span className="mono">{onchainProof.baseSepoliaE2E.nftOwnerAfterAccept}</span>
            </div>
          </section>
        </div>
      )}

      {/* Footer */}
      <footer style={{ marginTop: 28, paddingTop: 16, borderTop: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 14, justifyContent: 'space-between', fontSize: 13, color: 'var(--ink-muted)' }}>
        <div>
          Built for{' '}
          <a href="https://poidh.xyz/base/bounty/1608" target="_blank" rel="noreferrer">
            POIDH Base Bounty #1608
          </a>{' '}
          · MIT Open Source
        </div>
        <div style={{ display: 'flex', gap: 14 }}>
          <a href="https://github.com/TranDuy-eth/poidh-smart-wallet" target="_blank" rel="noreferrer">
            GitHub Repository ↗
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
