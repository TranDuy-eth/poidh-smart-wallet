import { NextResponse } from 'next/server';

const EXAMPLE_1608_CID = 'bafkreibk5inddzrd6obxrrc4jlih3icpdsoperai7w3a2upak72fhjkgkm';

export async function GET() {
  const items: Array<{ cid: string; title: string; url: string; badge: string }> = [
    {
      cid: EXAMPLE_1608_CID,
      title: 'Visualize the global Base economy',
      url: `https://poidh.xyz/d/${EXAMPLE_1608_CID}`,
      badge: '#1608 Example Draft',
    },
  ];

  try {
    const res = await fetch('https://poidh.xyz/api/bounty-drafts/recent', {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
      next: { revalidate: 180 },
    });
    if (res.ok) {
      const json = await res.json();
      const list = Array.isArray(json) ? json : Array.isArray(json?.drafts) ? json.drafts : [];
      for (const d of list.slice(0, 6)) {
        const cid = String(d.cid || d.id || '').trim();
        if (!cid || cid === EXAMPLE_1608_CID) continue;
        items.push({
          cid,
          title: String(d.title || d.name || cid.slice(0, 14)),
          url: `https://poidh.xyz/d/${cid}`,
          badge: 'poidh.xyz/ideas',
        });
      }
    }
  } catch {
    // keep example draft fallback
  }

  return NextResponse.json({ drafts: items });
}
