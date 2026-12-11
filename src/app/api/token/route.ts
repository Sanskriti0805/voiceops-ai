import { GoogleGenAI } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_MODELS, liveConfig } from "@/lib/liveConfig";
import { clientIp, rateLimit } from "@/lib/rateLimit";

// Mints a single-use ephemeral token so the browser can open a Live API WebSocket
// directly without ever seeing GEMINI_API_KEY. The full session config (prompt, tools,
// voice, VAD) is baked into the token: a constrained token makes the server ignore the
// client's setup, and it also stops a leaked token from being used as a free open session.

const MODELS = (process.env.LIVE_MODEL || DEFAULT_MODELS.join(",")).split(",").map((m) => m.trim()).filter(Boolean);
const LIMIT = Number(process.env.TOKENS_PER_HOUR || 30);

export async function POST(req: NextRequest) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "GEMINI_API_KEY is not set on the server. Add it to .env.local (local) or the host's environment variables." }, { status: 500 });
  }

  const body = (await req.json().catch(() => ({}))) as { passcode?: string; attempt?: number; handle?: string };
  const passcode = process.env.DEMO_PASSCODE;
  if (passcode && body.passcode !== passcode) return NextResponse.json({ error: "Wrong demo passcode." }, { status: 401 });

  if (!rateLimit("token", clientIp(req), LIMIT)) return NextResponse.json({ error: "Too many sessions from this address. Try again later." }, { status: 429 });

  const attempt = Math.max(0, Math.min(Number(body.attempt) || 0, MODELS.length - 1));
  const model = MODELS[attempt];
  const now = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey: key });
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 2 * 60_000).toISOString(),
        liveConnectConstraints: {
          model,
          config: { ...liveConfig, sessionResumption: body.handle ? { handle: body.handle } : {} },
        },
        httpOptions: { apiVersion: "v1alpha" },
      },
    });
    return NextResponse.json({ token: token.name, model, attempt, models: MODELS.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Could not create a Live API token: ${msg}` }, { status: 502 });
  }
}
