import { NextRequest, NextResponse } from 'next/server';

function extractCid(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/d\/([a-zA-Z0-9]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  const ipfsMatch = trimmed.match(/\/ipfs\/([a-zA-Z0-9]+)/);
  if (ipfsMatch?.[1]) return ipfsMatch[1];
  if (/^(bafk|bafy|Qm)[a-zA-Z0-9]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export async function GET(req: NextRequest) {
  const rawInput = req.nextUrl.searchParams.get('url') || req.nextUrl.searchParams.get('cid') || '';
  const cid = extractCid(rawInput);
  if (!cid) {
    return NextResponse.json({ error: 'Invalid POIDH draft URL or IPFS CID' }, { status: 400 });
  }

  const sources = [
    `https://poidh.xyz/d/${cid}/data`,
    `https://ipfs.io/ipfs/${cid}`,
  ];

  for (const src of sources) {
    try {
      const res = await fetch(src, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
        next: { revalidate: 300 },
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && (data.title || data.name || data.description)) {
        const rawAmount = data.amount ?? data.reward ?? data.value ?? '0.001';
        let amountEth = String(rawAmount);
        if (/^\d{12,}$/.test(amountEth)) {
          amountEth = (Number(BigInt(amountEth)) / 1e18).toString();
        }
        if (!Number(amountEth) || Number(amountEth) < 0.001) {
          amountEth = '0.001';
        }
        return NextResponse.json({
          cid,
          source: src,
          title: String(data.title || data.name || 'Untitled POIDH Draft'),
          description: String(data.description || ''),
          chain: String(data.chain || 'base').toLowerCase(),
          amountEth,
          isOpenBounty: Boolean(data.isOpenBounty ?? data.isMultiplayer ?? false),
        });
      }
    } catch {
      // try next gateway
    }
  }

  return NextResponse.json({ error: `Could not resolve draft ${cid}` }, { status: 404 });
}
