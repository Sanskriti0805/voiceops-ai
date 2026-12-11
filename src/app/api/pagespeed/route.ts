import { NextRequest, NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rateLimit";

// Live PageSpeed Insights lookup for any public URL the founder names.
// Works without a key at low volume; set PAGESPEED_API_KEY for higher quota.

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  const strategy = req.nextUrl.searchParams.get("strategy") === "desktop" ? "desktop" : "mobile";
  if (!url || !/^https?:\/\//i.test(url)) return NextResponse.json({ error: "Give a full https URL." }, { status: 400 });
  if (!rateLimit("pagespeed", clientIp(req), 20)) return NextResponse.json({ error: "Too many PageSpeed checks; try again later." }, { status: 429 });

  const api = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  api.searchParams.set("url", url);
  api.searchParams.set("strategy", strategy);
  api.searchParams.set("category", "performance");
  if (process.env.PAGESPEED_API_KEY) api.searchParams.set("key", process.env.PAGESPEED_API_KEY);

  try {
    const r = await fetch(api, { signal: AbortSignal.timeout(25_000) });
    const j = await r.json();
    if (!r.ok) return NextResponse.json({ error: j?.error?.message ?? "PageSpeed Insights error." }, { status: 502 });
    const audits = j.lighthouseResult?.audits ?? {};
    const opportunities = Object.values(audits as Record<string, { title: string; score: number | null; details?: { type?: string; overallSavingsMs?: number } }>)
      .filter((a) => a.details?.type === "opportunity" && (a.details.overallSavingsMs ?? 0) > 200)
      .sort((a, b) => (b.details!.overallSavingsMs ?? 0) - (a.details!.overallSavingsMs ?? 0))
      .slice(0, 3)
      .map((a) => `${a.title} (save ~${((a.details!.overallSavingsMs ?? 0) / 1000).toFixed(1)}s)`);
    return NextResponse.json({
      page: url,
      strategy,
      source: "PageSpeed Insights (live)",
      performance_score: Math.round((j.lighthouseResult?.categories?.performance?.score ?? 0) * 100),
      lcp_s: Number(((audits["largest-contentful-paint"]?.numericValue ?? 0) / 1000).toFixed(1)),
      cls: Number((audits["cumulative-layout-shift"]?.numericValue ?? 0).toFixed(2)),
      total_blocking_time_ms: Math.round(audits["total-blocking-time"]?.numericValue ?? 0),
      opportunities,
    });
  } catch {
    return NextResponse.json({ error: "PageSpeed Insights timed out." }, { status: 504 });
  }
}
