# SmartPOIDH — Non-Custodial Smart Wallet Frontend & EIP-7702 Layer for POIDH V3

Built for **[POIDH Base Bounty #1608](https://poidh.xyz/base/bounty/1608)** (*Build a smart wallet-friendly poidh frontend*).

- **Live App:** https://poidh-smart-wallet.vercel.app
- **Safe App Manifest:** https://poidh-smart-wallet.vercel.app/manifest.json
- **Target Bounty:** https://poidh.xyz/base/bounty/1608
- **License:** MIT

---

## 1. Root Cause in Unmodified `PoidhV3`

In [`PoidhV3.sol`](https://github.com/picsoritdidnthappen/poidh-v3/blob/main/src/PoidhV3.sol), the protocol enforces an EOA check **exclusively** inside `createSoloBounty` and `createOpenBounty`:

```solidity
if (msg.sender != tx.origin) revert ContractsCannotCreateBounties(); // 0x4b087ad8
```

Meanwhile:
- `acceptClaim`, `submitClaimForVote`, `resolveVote`, `cancelSoloBounty`, `cancelOpenBounty`, and `withdrawTo` do **not** require `msg.sender == tx.origin`.
- `PoidhClaimNFT` mints via `_mint` (not `_safeMint`) and transfers via callback-free `transferFrom` (not `safeTransferFrom`), so any Smart Contract Wallet (`Safe`, `Coinbase Smart Wallet`, `ERC-4337`) can hold `PoidhClaimNFT`s without implementing `IERC721Receiver`.

---

## 2. Architecture (Dual-Mode, Zero Persistent EOA Keys)

SmartPOIDH inspects `eth_getCode(connectedAddress)` automatically:

1. **Mode A — Contract Smart Wallets (`Safe{Wallet}`, `Coinbase Smart Wallet` ERC-4337, Kernel/Biconomy):**
   - Uses an **ephemeral** client-side EIP-7702 Type-4 (`0x04`) delegated proxy (`Poidh7702Delegate`) **only once during bounty creation** (`initializeAndCreate`), where `msg.sender == tx.origin` holds on `PoidhV3`.
   - `Poidh7702Delegate` binds `owner = SmartWallet` in ERC-7201 namespaced storage (`0x7c976b7938c1a525de047f71225d0ff47e883e9f9d604438b1be75cf7c89b600`), registers the proxy in `PoidhSmartWalletDirectory`, sweeps excess gas dust back to `SmartWallet` (`refundDust = true`), and the browser **immediately zeroizes** the ephemeral key.
   - All subsequent management (`acceptClaimAndDeliverNFT`, `submitClaimForVote`, `resolveVoteAndDeliverNFT`, `cancelAndWithdrawToOwner`, `sweepNftToOwner`, `sweepFundsToOwner`) is executed **directly on-chain by `SmartWallet` (`msg.sender == owner`)** — preserving full M-of-N Safe multisig & ERC-4337 Passkey governance from any device.
2. **Mode B — EIP-7702 Delegated Smart Accounts (`0xef0100...`):**
   - Detected automatically via `0xef0100` bytecode prefix and routed directly to `PoidhV3` with zero intermediary.

```mermaid
sequenceDiagram
  autonumber
  participant SW as Smart Wallet (Safe / Coinbase ERC-4337)
  participant P as Ephemeral EIP-7702 Proxy (Poidh7702Delegate)
  participant DIR as PoidhSmartWalletDirectory
  participant V3 as Unmodified PoidhV3
  participant NFT as PoidhClaimNFT

  Note over SW,P: Creation Only (Ephemeral key saved locally pre-tx, zeroized post-tx)
  SW->>P: Fund bountyAmount + refundable gas buffer
  P->>V3: Type-4 EIP-7702 initializeAndCreate() -> createSoloBounty / createOpenBounty
  P->>DIR: registerBountyProxy(SW, bountyId, isOpen, draftCid)
  P-->>SW: refundDust = true (returns unused gas ETH)

  Note over SW,NFT: Governance & NFT Delivery (Zero ephemeral keys!)
  SW->>P: acceptClaimAndDeliverNFT(bountyId, claimId)
  P->>V3: acceptClaim(bountyId, claimId)
  V3->>NFT: transferFrom(V3, P, claimId)
  P->>NFT: transferFrom(P, SW, claimId)
  Note over SW,NFT: ownerOf(claimId) == Smart Wallet
```

---

## 3. Supported Smart Wallets

- **Safe{Wallet} (v1.3.0 / v1.4.1):** Native Safe Apps SDK iframe connector (`manifest.json` with CORS headers) **plus** 1-click **Safe Transaction Builder JSON** export for offline M-of-N multisig signing.
- **Coinbase Smart Wallet (ERC-4337 Passkeys):** Native `coinbaseWallet({ preference: 'smartWalletOnly' })` connector.
- **EIP-6963 / EIP-7702 Smart Accounts:** Automatic bytecode detection (`0xef0100...` vs contract wallet vs EOA).

---

## 4. Security Assumptions, Limitations & Tradeoffs

| Area | Design & Mitigation |
| :--- | :--- |
| **Non-Custodial** | Zero backend signers, zero relayer custody, zero protocol changes to `PoidhV3`. |
| **No Persistent Ephemeral Keys** | Unlike encrypted-key sleeves stored long-term in `localStorage`, SmartPOIDH only needs the ephemeral key for `initializeAndCreate` and zeroizes it immediately after confirmation. |
| **Crash-Safe Recovery** | Before requesting funding from `SmartWallet`, browser `localStorage` persists `{ runnerKey, ownerSmartWallet, draftCid }` so a closed tab or RPC hiccup can retry `initializeAndCreate` or refund 100% of ETH to `ownerSmartWallet`. |
| **EIP-1559 Upfront Gas Buffer** | Clients fund `bountyAmount + 0.0002 ETH` buffer and dynamically estimate `gasLimit` (`>1.1M` gas for long draft descriptions); `refundDust = true` atomically returns unused ETH to `SmartWallet`. |
| **Front-Run & Recovery Guards** | `initializeAndCreate` restricts `msg.sender == address(this) || msg.sender == ownerSmartWallet`; `sweepNftToOwner` and `sweepFundsToOwner` are hardwired to transfer exclusively to `s.owner`. |
| **Network Limitation** | EIP-7702 Type-4 (`0x04`) transactions require Prague/Pectra-enabled EVM chains (live on Base Mainnet `8453`, Base Sepolia `84532`, Arbitrum One `42161`, Ethereum Mainnet `1`). |

---

## 5. Verified On-Chain & Fork Evidence

### A. Live Base Mainnet (`8453`) Production Contracts

| Component | Address | Verification |
| :--- | :--- | :--- |
| `PoidhSmartWalletDirectory` | `0x208ba91c8fb05145d48f0b6cdc2efe92f608e26c` | [Deploy Tx](https://basescan.org/tx/0x282aec22fba21323b49851b0683f853c43b29e9db7ee975ea1a5b5e08bdc4e06) |
| `Poidh7702Delegate` | `0x44707b26b6c36f97477d164a6084240c9e93e6d9` | [Deploy Tx](https://basescan.org/tx/0x482f56fb0252e0d57687470274bb73b84965526401e680fa2f3dbbfa3a3aa549) |
| Canonical `SafeProxy` v1.3.0 | `0xb0a4cd57b2e2583823e5bfa38331281afe91117a` | [Deploy Tx](https://basescan.org/tx/0x22e62ae5eeb78adb4cbb7edbb932efbde9d177fd4ee7e8d3a64b3ad760259d26) |
| Unmodified `PoidhV3` | `0x5555Fa783936C260f77385b4E153B9725feF1719` | [BaseScan](https://basescan.org/address/0x5555Fa783936C260f77385b4E153B9725feF1719) |
| `PoidhClaimNFT` | `0x27E117Cc9A8DA363442e7Bd0618939E3EEEACF6A` | [BaseScan](https://basescan.org/address/0x27E117Cc9A8DA363442e7Bd0618939E3EEEACF6A) |

### B. Full Live End-to-End Safe + EIP-7702 Lifecycle (`Base Sepolia 84532`)

Executed against unmodified upstream `PoidhV3` (`0x20ae2b57a7888dce926439bebdd60c7169e19e4f`) and `PoidhClaimNFT` (`0xc6bbb26671392ca643ad7c3ebc94b9cd18bb543f`) using the `#1608` example draft (`bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm` — *"Visualize the global Base economy"*):

1. **Deploy Canonical SafeProxy (`0x98A5d65066C5a2B5aAC9dB9d8dB3a44F993C01ab`):** [`0x5194eefc67f9b22a72bd7f07512e30d8950ec302ec919647e63287fe5ff62ed5`](https://sepolia.basescan.org/tx/0x5194eefc67f9b22a72bd7f07512e30d8950ec302ec919647e63287fe5ff62ed5)
2. **Safe Funds Ephemeral EIP-7702 Proxy (`0x65fc4D6122392b014d39b26Ef042F28103ace5fa`):** [`0x9b24eff255f0a629ea8d8fdc4f070ca0fd2b96b3170a9c8512d7d2009179bc1e`](https://sepolia.basescan.org/tx/0x9b24eff255f0a629ea8d8fdc4f070ca0fd2b96b3170a9c8512d7d2009179bc1e)
3. **EIP-7702 Type-4 `initializeAndCreate` (`BountyCreated` id `0`):** [`0x90b66669fc41247f3c513762875fe0e5dcc128eac1a201bc2df8bc7cd5d35929`](https://sepolia.basescan.org/tx/0x90b66669fc41247f3c513762875fe0e5dcc128eac1a201bc2df8bc7cd5d35929)
4. **Claimant Submits Claim (`ClaimCreated` id `1`):** [`0xc810e5568d706e332c0b6aaa8c658a164d04d50d97719cb13698fc0590a6309a`](https://sepolia.basescan.org/tx/0xc810e5568d706e332c0b6aaa8c658a164d04d50d97719cb13698fc0590a6309a)
5. **`Safe.execTransaction -> acceptClaimAndDeliverNFT(0, 1)` (`PoidhClaimNFT.ownerOf(1) == SafeProxy`):** [`0x2a4bc4db91c7afd0d09cb979fb64414251234e19f9de0f990f3e8a6fe8b909fb`](https://sepolia.basescan.org/tx/0x2a4bc4db91c7afd0d09cb979fb64414251234e19f9de0f990f3e8a6fe8b909fb)
6. **Claimant Pull-Payment Withdrawal (`withdrawTo`):** [`0x49e288c04f6b896da8f0c729a29df8fb0de99aafe69cde32a6f763fb3cf735bb`](https://sepolia.basescan.org/tx/0x49e288c04f6b896da8f0c729a29df8fb0de99aafe69cde32a6f763fb3cf735bb)

---

## 6. Setup & Testing

### Smart Contracts (Foundry Base Mainnet Fork — `10/10` Passing)

```bash
cd contracts
forge test --fork-url https://base-rpc.publicnode.com -vv
```

### Web Frontend (Next.js 15 + wagmi + viem)

```bash
cd web
npm install
npm run build
npm run dev
```
