import { GoogleGenAI } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";

// Mints a single-use ephemeral token so the browser can open a Live API
// WebSocket directly without ever seeing GEMINI_API_KEY.


const MODEL = process.env.LIVE_MODEL || "gemini-3.8-live";
const hits = new Map<string, number[]>();
const LIMIT = Number(process.env.TOKENS_PER_HOUR || 30);

export async function POST(req: NextRequest) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "GEMINI_API_KEY is not set on the server. Add it to .env.local (local) or the host's environment variables." }, { status: 500 });
  }

  const passcode = process.env.DEMO_PASSCODE;
  if (passcode) {
    const body = await req.json().catch(() => ({}));
    if (body?.passcode !== passcode) return NextResponse.json({ error: "Wrong demo passcode." }, { status: 401 });
  }

  // Best-effort per-instance rate limit so a public demo link cannot drain the key.
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= LIMIT) return NextResponse.json({ error: "Too many sessions from this address. Try again later." }, { status: 429 });
  hits.set(ip, [...recent, now]);

  try {
    const ai = new GoogleGenAI({ apiKey: key });
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
        liveConnectConstraints: { model: MODEL },
        httpOptions: { apiVersion: "v1alpha" },
      },
    });
    return NextResponse.json({ token: token.name, model: MODEL });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Could not create a Live API token: ${msg}` }, { status: 502 });
  }
}
