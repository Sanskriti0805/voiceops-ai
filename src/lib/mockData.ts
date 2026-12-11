// Sample business data for the demo store. Shapes mirror what the GA4 Data API,
// Search Console API and PageSpeed Insights API return, trimmed to what the agent needs.
// Swap these functions for real API calls once OAuth is wired (see README).

export const SITE = {
  name: "Chandan & Co.",
  domain: "chandanco.example",
  category: "D2C ayurvedic skincare",
  currency: "INR",
  sampleData: true,
};

export type Period = "last_7_days" | "last_28_days";

const traffic = {
  last_7_days: {
    sessions: 18420,
    users: 14980,
    sessions_change_vs_prev_period: "+38%",
    conversion_rate_pct: 0.9,
    prev_conversion_rate_pct: 1.6,
    orders: 166,
    revenue_inr: 412000,
    avg_order_value_inr: 2482,
    channels: [
      { channel: "Instagram (paid social)", sessions: 7800, conversion_rate_pct: 0.4, change: "+112%" },
      { channel: "Organic search", sessions: 5100, conversion_rate_pct: 1.5, change: "+4%" },
      { channel: "Direct", sessions: 2900, conversion_rate_pct: 1.9, change: "+2%" },
      { channel: "Google Ads (search)", sessions: 1720, conversion_rate_pct: 1.1, change: "-6%" },
      { channel: "Email", sessions: 900, conversion_rate_pct: 3.2, change: "+9%" },
    ],
    devices: [
      { device: "mobile", share_pct: 81, conversion_rate_pct: 0.6 },
      { device: "desktop", share_pct: 19, conversion_rate_pct: 2.2 },
    ],
  },
  last_28_days: {
    sessions: 61200,
    users: 49100,
    sessions_change_vs_prev_period: "+21%",
    conversion_rate_pct: 1.2,
    prev_conversion_rate_pct: 1.6,
    orders: 734,
    revenue_inr: 1790000,
    avg_order_value_inr: 2439,
    channels: [
      { channel: "Instagram (paid social)", sessions: 22100, conversion_rate_pct: 0.6, change: "+64%" },
      { channel: "Organic search", sessions: 19800, conversion_rate_pct: 1.6, change: "+5%" },
      { channel: "Direct", sessions: 10900, conversion_rate_pct: 1.8, change: "+1%" },
      { channel: "Google Ads (search)", sessions: 5600, conversion_rate_pct: 1.2, change: "-3%" },
      { channel: "Email", sessions: 2800, conversion_rate_pct: 3.4, change: "+7%" },
    ],
    devices: [
      { device: "mobile", share_pct: 78, conversion_rate_pct: 0.8 },
      { device: "desktop", share_pct: 22, conversion_rate_pct: 2.3 },
    ],
  },
};

const funnel = {
  last_7_days: {
    steps: [
      { step: "Landing", users: 18420 },
      { step: "Product view", users: 9950 },
      { step: "Add to cart", users: 2410 },
      { step: "Checkout started", users: 1180 },
      { step: "Shipping step", users: 690 },
      { step: "Payment step", users: 240 },
      { step: "Purchase", users: 166 },
    ],
    biggest_drop: {
      from: "Shipping step",
      to: "Payment step",
      drop_pct: 65,
      mobile_drop_pct: 71,
      desktop_drop_pct: 38,
    },
    observations: [
      "A ₹99 shipping fee is first shown at the shipping step; it is not visible on product pages.",
      "Mobile checkout page median load (LCP) is 5.8s in the field data.",
      "Instagram visitors add to cart at a normal rate but abandon at shipping more than any other channel.",
    ],
  },
  last_28_days: {
    steps: [
      { step: "Landing", users: 61200 },
      { step: "Product view", users: 34100 },
      { step: "Add to cart", users: 8900 },
      { step: "Checkout started", users: 4300 },
      { step: "Shipping step", users: 2600 },
      { step: "Payment step", users: 1050 },
      { step: "Purchase", users: 734 },
    ],
    biggest_drop: {
      from: "Shipping step",
      to: "Payment step",
      drop_pct: 60,
      mobile_drop_pct: 66,
      desktop_drop_pct: 36,
    },
    observations: [
      "Shipping-step abandonment rose from 48% to 60% after the Instagram campaign launched.",
    ],
  },
};

const search = {
  last_28_days: {
    totals: { clicks: 9120, impressions: 402000, ctr_pct: 2.3, avg_position: 11.4 },
    queries: [
      { query: "kumkumadi oil", clicks: 120, impressions: 10900, ctr_pct: 1.1, position: 4.2, page: "/products/kumkumadi-oil" },
      { query: "chandan face pack", clicks: 1480, impressions: 15100, ctr_pct: 9.8, position: 2.1, page: "/products/chandan-face-pack" },
      { query: "ayurvedic face serum", clicks: 310, impressions: 22400, ctr_pct: 1.4, position: 8.7, page: "/collections/serums" },
      { query: "ubtan for glowing skin", clicks: 640, impressions: 9800, ctr_pct: 6.5, position: 3.4, page: "/products/haldi-ubtan" },
      { query: "natural sunscreen india", clicks: 45, impressions: 18700, ctr_pct: 0.2, position: 23.5, page: "/products/mineral-spf-40" },
    ],
    issues: [
      {
        page: "/products/kumkumadi-oil",
        problem: 'Meta title is "Product 14 | Shop" — generic, so CTR is 1.1% despite ranking #4.',
        current_title: "Product 14 | Shop",
      },
      {
        page: "/products/mineral-spf-40",
        problem: "Ranks on page 3; no structured data and thin description (62 words).",
      },
    ],
  },
};
// The 7-day view reuses the 28-day query mix at a quarter of the volume.
const search7 = {
  totals: { clicks: 2210, impressions: 98400, ctr_pct: 2.2, avg_position: 11.6 },
  queries: search.last_28_days.queries.map((q) => ({
    ...q,
    clicks: Math.round(q.clicks / 4),
    impressions: Math.round(q.impressions / 4),
  })),
  issues: search.last_28_days.issues,
};

const pagespeedCache: Record<string, object> = {
  "/checkout|mobile": {
    performance_score: 38,
    lcp_s: 5.8,
    cls: 0.21,
    total_blocking_time_ms: 890,
    opportunities: [
      "Hero and trust-badge images are 1.9 MB unoptimised (save ~2.4s).",
      "Third-party chat widget blocks the main thread for 640 ms.",
      "Two render-blocking scripts in <head> (save ~0.9s).",
    ],
  },
  "/checkout|desktop": { performance_score: 74, lcp_s: 2.1, cls: 0.08, total_blocking_time_ms: 210, opportunities: ["Defer chat widget."] },
  "/|mobile": {
    performance_score: 61,
    lcp_s: 3.4,
    cls: 0.05,
    total_blocking_time_ms: 420,
    opportunities: ["Instagram feed embed loads 1.1 MB of script on first paint."],
  },
  "/products/kumkumadi-oil|mobile": {
    performance_score: 72,
    lcp_s: 2.6,
    cls: 0.03,
    total_blocking_time_ms: 300,
    opportunities: ["Serve product images as WebP."],
  },
};

export function getTraffic(period: Period = "last_7_days") {
  return { site: SITE.domain, period, source: "Google Analytics 4 (sample data)", ...traffic[period] };
}

export function getFunnel(period: Period = "last_7_days", device?: string) {
  return { site: SITE.domain, period, device: device ?? "all", source: "GA4 funnel exploration (sample data)", ...funnel[period] };
}

export function getSearch(period: Period = "last_28_days") {
  const d = period === "last_7_days" ? search7 : search.last_28_days;
  return { site: SITE.domain, period, source: "Google Search Console (sample data)", ...d };
}

export function getCachedPagespeed(path: string, strategy: "mobile" | "desktop") {
  const key = `${path || "/"}|${strategy}`;
  const hit = pagespeedCache[key];
  return hit ? { page: path, strategy, source: "PageSpeed Insights (cached run on sample site)", ...hit } : null;
}
