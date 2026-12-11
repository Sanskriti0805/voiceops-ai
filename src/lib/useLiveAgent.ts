"use client";

import { GoogleGenAI, type LiveServerMessage, type Session, type FunctionResponse } from "@google/genai";
import { useCallback, useEffect, useRef, useState } from "react";
import { MicCapture, PcmPlayer } from "./audio";
import { liveConfig } from "./liveConfig";
import { runTool, summariseCall } from "./tools";
import { workspace, APPROVER, type Draft, type LogStatus } from "./workspace";

export type Status = "idle" | "connecting" | "live" | "error";

export interface Line {
  id: string;
  role: "user" | "agent";
  text: string;
  lang?: string;
  latencyMs?: number;
  interrupted?: boolean;
  typed?: boolean;
}

const HI =
  /\b(hai|hain|nahi|nahin|kyun|kya|mera|meri|mere|karo|kar|aur|lekin|bhi|toh|haan|theek|wala|wali|raha|rahi|rahe|kitna|kitne|abhi|sab|batao|chahiye|kaise)\b/i;
const TA = /\b(enna|illa|seri|venum|pannunga|pannu|irukku|romba|konjam|sollu|epdi|enakku)\b/i;
// English words that Gemini often transcribes in Devanagari when people code-switch.
const EN_IN_DEVANAGARI =
  /(वेबसाइट|ट्रैफिक|ट्रैफ़िक|सेल्स|सेल|पेज|चेकआउट|मोबाइल|टास्क|बजट|डिस्काउंट|शिपिंग|फ्री|अलर्ट|कन्वर्जन|कन्वर्ज़न|प्रायोरिटी|टीम|कैंपेन|इंस्टाग्राम|गूगल|प्रॉब्लम|अपडेट|स्पीड|प्रोडक्ट|ऑर्डर)/;
const EN_IN_TAMIL = /(வெப்சைட்|டிராஃபிக்|சேல்ஸ்|பேஜ்|மொபைல்|டாஸ்க்|பட்ஜெட்|சர்ச்|ப்ராப்ளம்)/;

export function detectLang(t: string): string {
  if (/[஀-௿]/.test(t)) return /[a-z]{3,}/i.test(t) || EN_IN_TAMIL.test(t) ? "Tanglish" : "Tamil";
  if (/[ऀ-ॿ]/.test(t)) return /[a-z]{3,}/i.test(t) || EN_IN_DEVANAGARI.test(t) ? "Hinglish" : "Hindi";
  if (TA.test(t)) return "Tanglish";
  if (HI.test(t)) return "Hinglish";
  return "English";
}

export function useLiveAgent() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [model, setModel] = useState<string>("");
  const [noise, setNoiseState] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerMode, setSpeakerModeState] = useState(false);

  const session = useRef<Session | null>(null);
  const mic = useRef<MicCapture | null>(null);
  const player = useRef<PcmPlayer | null>(null);
  const meter = useRef<number | null>(null);
  const userLine = useRef<string | null>(null);
  const agentLine = useRef<string | null>(null);
  const pendingLatency = useRef<number | undefined>(undefined);
  const lastVoiceAt = useRef(0);
  const agentDoneAt = useRef(0);
  const textSentAt = useRef(0);
  const lastUserInputAt = useRef(0);
  const turnHasAudio = useRef(false);
  const noiseFloor = useRef(0.004);
  const mutedRef = useRef(false);
  const noiseRef = useRef(0);
  const speakerRef = useRef(false);
  const callLog = useRef(new Map<string, string>()); // function call id -> log row id
  const resumeHandle = useRef<string | null>(null);
  const setupDone = useRef(false);
  const reconnectRef = useRef<(reason: string) => void>(() => {});

  const appendTo = useCallback((role: "user" | "agent", chunk: string) => {
    const ref = role === "user" ? userLine : agentLine;
    if (!ref.current) {
      const id = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      ref.current = id;
      const latencyMs = role === "agent" ? pendingLatency.current : undefined;
      if (role === "agent") pendingLatency.current = undefined;
      setLines((l) => [...l, { id, role, text: chunk, lang: role === "user" ? detectLang(chunk) : undefined, latencyMs }]);
    } else {
      const id = ref.current;
      setLines((l) => l.map((x) => (x.id === id ? { ...x, text: x.text + chunk, lang: role === "user" ? detectLang(x.text + chunk) : x.lang } : x)));
    }
  }, []);

  const patchLine = useCallback((id: string | null, patch: Partial<Line>) => {
    if (!id) return;
    setLines((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }, []);

  // One path for every way a session can end, so nothing leaks into the next one.
  const teardown = useCallback(() => {
    if (meter.current) clearInterval(meter.current);
    meter.current = null;
    const s = session.current;
    session.current = null;
    try {
      s?.close();
    } catch {}
    mic.current?.stop();
    mic.current = null;
    player.current?.close();
    player.current = null;
    userLine.current = null;
    agentLine.current = null;
    callLog.current.clear();
    resumeHandle.current = null;
    setupDone.current = false;
  }, []);

  const handleToolCall = useCallback(async (msg: LiveServerMessage, s: Session) => {
    const calls = msg.toolCall?.functionCalls ?? [];
    const responses: FunctionResponse[] = [];
    for (const call of calls) {
      const name = call.name ?? "";
      const args = (call.args ?? {}) as Record<string, unknown>;
      const rowId = workspace.log({ actor: "agent", tool: name, args, status: "running", summary: `Running ${name.replace(/_/g, " ")}…` });
      if (call.id) callLog.current.set(call.id, rowId);
      const t0 = performance.now();
      const r = await runTool(name, args, { lastUserInputAt: lastUserInputAt.current });
      const ms = Math.round(performance.now() - t0);
      const status: LogStatus =
        name === "flag_unclear_input" ? "clarify" : name === "undo_last_action" && r.status === "ok" ? "undone" : (r.status as LogStatus);
      workspace.updateLog(rowId, { status, summary: summariseCall(name, args, r), ms, data: r.status === "ok" ? r.data : undefined });
      responses.push({ id: call.id, name, response: { ...r } });
    }
    // Reply on the session that asked, never on one opened after a reconnect.
    if (session.current === s) s.sendToolResponse({ functionResponses: responses });
  }, []);

  const onMessage = useCallback(
    (msg: LiveServerMessage) => {
      const s = session.current;
      if (msg.toolCall && s) {
        void handleToolCall(msg, s);
        return;
      }
      if (msg.toolCallCancellation) {
        for (const id of msg.toolCallCancellation.ids ?? []) {
          const row = callLog.current.get(id);
          if (row) workspace.updateLog(row, { status: "cancelled", summary: "Cancelled: user interrupted before the result was used" });
        }
      }
      if (msg.setupComplete) setupDone.current = true;
      if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) {
        resumeHandle.current = msg.sessionResumptionUpdate.newHandle;
      }
      if (msg.goAway) reconnectRef.current(`server asked to reconnect (${msg.goAway.timeLeft ?? "soon"} left)`);
      const sc = msg.serverContent;
      if (!sc) return;

      if (sc.interrupted) {
        player.current?.flush();
        patchLine(agentLine.current, { interrupted: true });
        agentLine.current = null;
        userLine.current = null;
        turnHasAudio.current = false;
        workspace.log({ actor: "system", status: "info", summary: "Barge-in: user interrupted, agent stopped speaking" });
      }

      if (sc.inputTranscription?.text) {
        lastUserInputAt.current = Date.now();
        appendTo("user", sc.inputTranscription.text);
      }

      for (const part of sc.modelTurn?.parts ?? []) {
        const data = part.inlineData?.data;
        if (data && part.inlineData?.mimeType?.startsWith("audio/")) {
          if (!turnHasAudio.current) {
            turnHasAudio.current = true;
            const now = performance.now();
            const fromText = textSentAt.current && now - textSentAt.current < 15000 ? now - textSentAt.current : 0;
            const fromVoice = lastVoiceAt.current > agentDoneAt.current && now - lastVoiceAt.current < 8000 ? now - lastVoiceAt.current : 0;
            const latency = Math.round(fromText || fromVoice);
            textSentAt.current = 0;
            // Under ~150 ms means the meter caught noise, not the end of speech; don't report it.
            if (latency >= 150) {
              workspace.addLatency(latency);
              if (agentLine.current) patchLine(agentLine.current, { latencyMs: latency });
              else pendingLatency.current = latency;
            }
          }
          player.current?.play(data);
        }
      }

      if (sc.outputTranscription?.text) appendTo("agent", sc.outputTranscription.text);

      if (sc.turnComplete) {
        agentLine.current = null;
        userLine.current = null;
        turnHasAudio.current = false;
        agentDoneAt.current = performance.now();
      }
    },
    [appendTo, handleToolCall, patchLine],
  );

  const disconnect = useCallback(() => {
    teardown();
    setStatus("idle");
  }, [teardown]);

  // Opens one Live session. On a fresh start it walks the model fallback list; on a
  // reconnect it passes the resume handle so the conversation continues where it was.
  const openSession = useCallback(
    (passcode: string | undefined, firstAttempt: number, handle: string | null): Promise<Session> => {
      const tryModel = async (attempt: number): Promise<Session> => {
        const r = await fetch("/api/token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ passcode, attempt, handle }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Token request failed");

        setupDone.current = false;
        const ai = new GoogleGenAI({ apiKey: j.token, httpOptions: { apiVersion: "v1alpha" } });
        let s: Session | null = null;
        const opened = new Promise<Session>((resolve, reject) => {
          ai.live
            .connect({
              model: j.model,
              config: { ...liveConfig, sessionResumption: handle ? { handle } : {} },
              callbacks: {
                onmessage: (msg) => {
                  if (msg.setupComplete && s) resolve(s);
                  onMessage(msg);
                },
                onerror: (e) => reject(new Error(e.message || "Live API connection error")),
                onclose: (e) => {
                  if (!setupDone.current) {
                    reject(Object.assign(new Error(e.reason || `closed (${e.code})`), { beforeSetup: true, attempt: j.attempt, models: j.models }));
                    return;
                  }
                  if (session.current !== s) return; // an old session closing after a reconnect
                  if (e.code !== 1000) {
                    if (resumeHandle.current) {
                      reconnectRef.current(`connection dropped (${e.code}${e.reason ? `: ${e.reason}` : ""})`);
                      return;
                    }
                    setError(`Connection closed: ${e.reason || e.code}`);
                  }
                  setStatus("idle");
                  teardown();
                },
              },
            })
            .then((sess) => {
              s = sess;
              session.current = sess; // tool calls can arrive right after setup
              if (setupDone.current) resolve(sess);
            }, reject);
          setTimeout(() => reject(new Error("Live API did not finish setup within 15 s")), 15000);
        });
        try {
          const sess = await opened;
          setModel(j.model);
          return sess;
        } catch (e) {
          const err = e as Error & { beforeSetup?: boolean; attempt?: number; models?: number };
          const failed = s as Session | null;
          try {
            failed?.close();
          } catch {}
          if (failed && session.current === failed) session.current = null;
          if (err.beforeSetup && !handle && (err.attempt ?? 0) + 1 < (err.models ?? 1)) {
            workspace.log({ actor: "system", status: "info", summary: `${j.model} unavailable (${err.message}); trying the next model` });
            return tryModel((err.attempt ?? 0) + 1);
          }
          throw e;
        }
      };
      return tryModel(firstAttempt);
    },
    [onMessage, teardown],
  );

  const passcodeRef = useRef<string | undefined>(undefined);

  const connect = useCallback(
    async (passcode?: string) => {
      if (session.current || status === "connecting") return;
      passcodeRef.current = passcode;
      setError(null);
      setStatus("connecting");
      try {
        // Ask for the mic first: if it is refused, no Live session is opened at all.
        const m = new MicCapture();
        mic.current = m;
        await m.start((b64) => {
          if (mutedRef.current) return;
          // Speaker mode: don't stream the room while the agent talks, so it can't hear itself.
          if (speakerRef.current && player.current?.speaking) return;
          session.current?.sendRealtimeInput({ audio: { data: b64, mimeType: "audio/pcm;rate=16000" } });
        });
        m.setNoise(noiseRef.current);

        player.current = new PcmPlayer();
        await player.current.resume();

        const s = await openSession(passcode, 0, null);
        session.current = s;

        // End-of-speech meter for the latency badge. Ignores the agent's own voice and
        // tracks the room's noise floor so a noisy venue doesn't look like constant speech.
        meter.current = window.setInterval(() => {
          if (mutedRef.current || player.current?.speaking) return;
          const lvl = m.level();
          noiseFloor.current = lvl < noiseFloor.current ? noiseFloor.current * 0.9 + lvl * 0.1 : noiseFloor.current * 0.995 + lvl * 0.005;
          if (lvl > Math.max(0.02, noiseFloor.current * 3)) lastVoiceAt.current = performance.now();
        }, 40);

        setStatus("live");
        workspace.log({ actor: "system", status: "info", summary: "Live session opened" });
        s.sendRealtimeInput({ text: "(The founder has just opened VoiceOps AI. Greet them.)" });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(/Permission|NotAllowed/i.test(msg) ? "Microphone permission was denied. Allow it in the address bar and try again." : msg);
        setStatus("error");
        teardown();
      }
    },
    [openSession, status, teardown],
  );

  // Seamless reconnect: keep the mic and speaker, swap the WebSocket, resume the conversation.
  const reconnecting = useRef(false);
  useEffect(() => {
    reconnectRef.current = (reason: string) => {
      if (reconnecting.current || !mic.current) return;
      reconnecting.current = true;
      const old = session.current;
      workspace.log({ actor: "system", status: "info", summary: `Reconnecting: ${reason}` });
      openSession(passcodeRef.current, 0, resumeHandle.current)
        .then((s) => {
          session.current = s;
          try {
            old?.close();
          } catch {}
          workspace.log({ actor: "system", status: "info", summary: "Reconnected; conversation resumed" });
        })
        .catch((e) => {
          setError(`Reconnect failed: ${e instanceof Error ? e.message : String(e)}`);
          setStatus("idle");
          teardown();
        })
        .finally(() => (reconnecting.current = false));
    };
  }, [openSession, teardown]);

  const sendText = useCallback((text: string) => {
    if (!session.current || !text.trim()) return;
    player.current?.flush();
    textSentAt.current = performance.now();
    lastUserInputAt.current = Date.now();
    userLine.current = null;
    agentLine.current = null;
    setLines((l) => [...l, { id: `user-${Date.now()}`, role: "user", text, lang: detectLang(text), typed: true }]);
    session.current.sendRealtimeInput({ text });
  }, []);

  // Human-in-the-loop: the approver's decision is executed here and fed back so the agent can say it aloud.
  const decide = useCallback((draft: Draft, approved: boolean) => {
    const current = workspace.getDraft(draft.id);
    if (!current || current.state !== "awaiting_approval") return;
    if (approved) workspace.execute(current);
    else workspace.setDraftState(current.id, "rejected");
    workspace.log({
      actor: "human",
      status: approved ? "approved" : "rejected",
      summary: `${APPROVER} ${approved ? "approved" : "rejected"} ${current.id}: ${current.summary}`,
    });
    session.current?.sendRealtimeInput({
      text: `[Approval update — system message, not the founder speaking] The ${APPROVER} ${approved ? "APPROVED" : "REJECTED"} ${current.id} (${current.summary}).${approved ? " It has been executed." : ""} Tell the founder in one sentence.`,
    });
  }, []);

  const setNoise = useCallback((v: number) => {
    noiseRef.current = v;
    setNoiseState(v);
    mic.current?.setNoise(v);
  }, []);

  const setSpeakerMode = useCallback((v: boolean) => {
    speakerRef.current = v;
    setSpeakerModeState(v);
  }, []);

  const toggleMute = useCallback(() => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    if (mutedRef.current) session.current?.sendRealtimeInput({ audioStreamEnd: true });
  }, []);

  useEffect(() => () => teardown(), [teardown]);

  return {
    status,
    error,
    lines,
    model,
    noise,
    muted,
    speakerMode,
    connect,
    disconnect,
    sendText,
    decide,
    setNoise,
    setSpeakerMode,
    toggleMute,
    clearLines: () => setLines([]),
    micLevel: () => (mutedRef.current ? 0 : (mic.current?.level() ?? 0)),
    agentLevel: () => player.current?.level() ?? 0,
  };
}
