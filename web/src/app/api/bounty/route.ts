import { NextRequest, NextResponse } from 'next/server';
import { createPublicClient, http, formatEther, type Address } from 'viem';
import { base, baseSepolia, arbitrum, mainnet } from 'wagmi/chains';
import {
  CHAINS_CONFIG,
  POIDH_V3_ABI,
  POIDH_NFT_ABI,
  DIRECTORY_ABI,
  DELEGATE_ABI,
  type SupportedChainId,
} from '@/lib/contracts';

const VIEM_CHAINS = {
  8453: base,
  84532: baseSepolia,
  42161: arbitrum,
  1: mainnet,
} as const;

export async function GET(req: NextRequest) {
  const chainIdParam = Number(req.nextUrl.searchParams.get('chainId') || '8453') as SupportedChainId;
  const rawId = Number(req.nextUrl.searchParams.get('id') || '0');
  const cfg = CHAINS_CONFIG[chainIdParam];
  if (!cfg || Number.isNaN(rawId) || rawId < 0) {
    return NextResponse.json({ error: 'Invalid chainId or bounty id' }, { status: 400 });
  }

  const pub = createPublicClient({
    chain: VIEM_CHAINS[chainIdParam],
    transport: http(cfg.rpcUrl),
  });

  try {
    let mcpData: Record<string, unknown> | null = null;
    if (chainIdParam !== 84532) {
      try {
        const mcpRes = await fetch('https://poidh.xyz/api/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'get_bounty', arguments: { chain: cfg.slug, id: rawId } },
          }),
          signal: AbortSignal.timeout(7000),
        });
        if (mcpRes.ok) {
          const j = await mcpRes.json();
          const txt = j?.result?.content?.[0]?.text;
          if (txt) mcpData = JSON.parse(txt);
        }
      } catch {
        // fallback to direct on-chain reads
      }
    }

    const onChainId = BigInt(
      mcpData && typeof mcpData.onChainId === 'number'
        ? mcpData.onChainId
        : chainIdParam === 8453 && rawId >= cfg.poidhFrontendOffset
          ? rawId - cfg.poidhFrontendOffset
          : rawId
    );

    const b = await pub.readContract({
      address: cfg.poidhV3,
      abi: POIDH_V3_ABI,
      functionName: 'bounties',
      args: [onChainId],
    });

    let proxyAddress: Address | null = null;
    let smartWalletOwner: Address | null = null;
    if (cfg.directory) {
      try {
        const p = await pub.readContract({
          address: cfg.directory,
          abi: DIRECTORY_ABI,
          functionName: 'getProxyForBounty',
          args: [onChainId],
        });
        if (p && p !== '0x0000000000000000000000000000000000000000') {
          proxyAddress = p;
          smartWalletOwner = await pub.readContract({
            address: p,
            abi: DELEGATE_ABI,
            functionName: 'owner',
          });
        }
      } catch {
        // ignore if not registered in directory
      }
    }

    // Collect claims from MCP or on-chain bountyClaims(onChainId, i)
    const claimsList: Array<{
      claimId: string;
      title: string;
      description: string;
      issuer: string;
      uri: string;
      accepted: boolean;
      nftOwner: string | null;
    }> = [];

    if (mcpData && Array.isArray(mcpData.claims)) {
      for (const c of mcpData.claims as Array<Record<string, unknown>>) {
        const cid = String(c.claimId ?? '');
        let nftOwner: string | null = null;
        if (cid && cfg.poidhNft !== '0x0000000000000000000000000000000000000000') {
          try {
            nftOwner = await pub.readContract({
              address: cfg.poidhNft,
              abi: POIDH_NFT_ABI,
              functionName: 'ownerOf',
              args: [BigInt(cid)],
            });
          } catch {}
        }
        claimsList.push({
          claimId: cid,
          title: String(c.title || `Claim #${cid}`),
          description: String(c.description || ''),
          issuer: String(c.issuerAddress || ''),
          uri: String(c.uri || ''),
          accepted: Boolean(c.isAccepted),
          nftOwner,
        });
      }
    } else {
      for (let i = 0; i < 12; i++) {
        try {
          const cid = await pub.readContract({
            address: cfg.poidhV3,
            abi: POIDH_V3_ABI,
            functionName: 'bountyClaims',
            args: [onChainId, BigInt(i)],
          });
          const c = await pub.readContract({
            address: cfg.poidhV3,
            abi: POIDH_V3_ABI,
            functionName: 'claims',
            args: [cid],
          });
          let nftOwner: string | null = null;
          let uri = '';
          if (cfg.poidhNft !== '0x0000000000000000000000000000000000000000') {
            try {
              nftOwner = await pub.readContract({
                address: cfg.poidhNft,
                abi: POIDH_NFT_ABI,
                functionName: 'ownerOf',
                args: [cid],
              });
              uri = await pub.readContract({
                address: cfg.poidhNft,
                abi: POIDH_NFT_ABI,
                functionName: 'tokenURI',
                args: [cid],
              });
            } catch {}
          }
          claimsList.push({
            claimId: cid.toString(),
            title: c[4],
            description: c[5],
            issuer: c[1],
            uri,
            accepted: c[7],
            nftOwner,
          });
        } catch {
          break;
        }
      }
    }

    const votingClaim = await pub.readContract({
      address: cfg.poidhV3,
      abi: POIDH_V3_ABI,
      functionName: 'bountyCurrentVotingClaim',
      args: [onChainId],
    });

    return NextResponse.json({
      chainId: chainIdParam,
      onChainId: onChainId.toString(),
      frontendId: chainIdParam === 8453 ? Number(onChainId) + cfg.poidhFrontendOffset : Number(onChainId),
      issuer: b[1],
      title: b[2],
      description: b[3],
      amountEth: formatEther(b[4]),
      claimer: b[5],
      acceptedClaimId: b[7].toString(),
      proxyAddress,
      smartWalletOwner,
      votingClaimId: votingClaim.toString(),
      isMultiplayer: Boolean(mcpData?.isMultiplayer ?? false),
      claims: claimsList,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load bounty' },
      { status: 500 }
    );
  }
}
