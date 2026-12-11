import type { NextRequest } from "next/server";

// Best-effort, per-instance limiter for a public demo link. Not a security boundary:
// set DEMO_PASSCODE for that.

const buckets = new Map<string, number[]>();

// The proxy appends the real client address last; the first entries are whatever the client sent.
export function clientIp(req: NextRequest) {
  const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] || req.headers.get("x-real-ip") || "local";
}

export function rateLimit(scope: string, ip: string, perHour: number) {
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= perHour) return false;
  buckets.set(key, [...recent, now]);
  return true;
}
