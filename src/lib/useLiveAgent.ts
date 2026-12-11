"use client";

import { GoogleGenAI, Modality, type LiveServerMessage, type Session, type FunctionResponse } from "@google/genai";
import { useCallback, useEffect, useRef, useState } from "react";
import { MicCapture, PcmPlayer } from "./audio";
import { SYSTEM_INSTRUCTION } from "./prompt";
import { functionDeclarations, runTool, summariseCall } from "./tools";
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

const HI = /\b(hai|hain|nahi|nahin|kyun|kya|mera|meri|mere|karo|kar|aur|lekin|bhi|toh|haan|theek|wala|wali|raha|rahi|rahe|kitna|kitne|abhi|sab|batao|chahiye|kaise)\b/i;
const TA = /\b(enna|illa|seri|venum|pannunga|pannu|irukku|romba|konjam|sollu|epdi|enakku)\b/i;

export function detectLang(t: string): string {
  if (/[஀-௿]/.test(t)) return /[a-z]{3,}/i.test(t) ? "Tanglish" : "Tamil";
  if (/[ऀ-ॿ]/.test(t)) return /[a-z]{3,}/i.test(t) ? "Hinglish" : "Hindi";
  if (TA.test(t)) return "Tanglish";
  if (HI.test(t)) return "Hinglish";
  return "English";
}

const VOICE_THRESHOLD = 0.02;

export function useLiveAgent() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [model, setModel] = useState<string>("");
  const [noise, setNoiseState] = useState(0);
  const [muted, setMuted] = useState(false);

  const session = useRef<Session | null>(null);
  const mic = useRef<MicCapture | null>(null);
  const player = useRef<PcmPlayer | null>(null);
  const userLine = useRef<string | null>(null);
  const agentLine = useRef<string | null>(null);
  const lastVoiceAt = useRef(0);
  const agentDoneAt = useRef(0);
  const textSentAt = useRef(0);
  const turnHasAudio = useRef(false);
  const mutedRef = useRef(false);
  const meter = useRef<number | null>(null);
  const pendingLatency = useRef<number | undefined>(undefined);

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
      setLines((l) =>
        l.map((x) => (x.id === id ? { ...x, text: x.text + chunk, lang: role === "user" ? detectLang(x.text + chunk) : x.lang } : x)),
      );
    }
  }, []);

  const patchLine = useCallback((id: string | null, patch: Partial<Line>) => {
    if (!id) return;
    setLines((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }, []);

  const handleToolCall = useCallback(async (msg: LiveServerMessage) => {
    const calls = msg.toolCall?.functionCalls ?? [];
    const responses: FunctionResponse[] = [];
    for (const call of calls) {
      const name = call.name ?? "";
      const args = (call.args ?? {}) as Record<string, unknown>;
      const t0 = performance.now();
      const r = await runTool(name, args);
      const ms = Math.round(performance.now() - t0);
      const status: LogStatus =
        name === "flag_unclear_input" ? "clarify" : name === "undo_last_action" && r.status === "ok" ? "undone" : (r.status as LogStatus);
      workspace.log({ actor: "agent", tool: name, args, status, summary: summariseCall(name, args, r), ms });
      responses.push({ id: call.id, name, response: { ...r } });
    }
    session.current?.sendToolResponse({ functionResponses: responses });
  }, []);

  const onMessage = useCallback(
    (msg: LiveServerMessage) => {
      if (msg.toolCall) {
        void handleToolCall(msg);
        return;
      }
      if (msg.toolCallCancellation) {
        workspace.log({ actor: "system", status: "cancelled", summary: `Tool call cancelled by interruption (${msg.toolCallCancellation.ids?.join(", ")})` });
      }
      if (msg.goAway) {
        workspace.log({ actor: "system", status: "info", summary: `Session ending in ${msg.goAway.timeLeft}; reconnect to continue.` });
      }
      const sc = msg.serverContent;
      if (!sc) return;

      if (sc.interrupted) {
        player.current?.flush();
        patchLine(agentLine.current, { interrupted: true });
        agentLine.current = null;
        turnHasAudio.current = false;
        workspace.log({ actor: "system", status: "info", summary: "Barge-in: user interrupted, agent stopped speaking" });
      }

      if (sc.inputTranscription?.text) {
        if (agentLine.current && !turnHasAudio.current) agentLine.current = null;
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
            userLine.current = null;
            if (latency > 0) {
              workspace.addLatency(latency);
              if (agentLine.current) patchLine(agentLine.current, { latencyMs: latency });
              else pendingLatency.current = latency;
            }
          }
          player.current?.play(data);
        }
      }

      if (sc.outputTranscription?.text) {
        userLine.current = null;
        appendTo("agent", sc.outputTranscription.text);
      }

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
    if (meter.current) clearInterval(meter.current);
    meter.current = null;
    session.current?.close();
    session.current = null;
    mic.current?.stop();
    mic.current = null;
    player.current?.close();
    player.current = null;
    setStatus("idle");
  }, []);

  const connect = useCallback(
    async (passcode?: string) => {
      setError(null);
      setStatus("connecting");
      try {
        const r = await fetch("/api/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? "Token request failed");
        setModel(j.model);

        player.current = new PcmPlayer();
        await player.current.resume();

        const ai = new GoogleGenAI({ apiKey: j.token, httpOptions: { apiVersion: "v1alpha" } });
        const s = await ai.live.connect({
          model: j.model,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: [{ functionDeclarations }],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
          },
          callbacks: {
            onmessage: onMessage,
            onerror: (e) => {
              setError(e.message || "Live API connection error");
              setStatus("error");
            },
            onclose: (e) => {
              if (e.code !== 1000 && e.reason) setError(`Connection closed: ${e.reason}`);
              setStatus((st) => (st === "error" ? st : "idle"));
              mic.current?.stop();
            },
          },
        });
        session.current = s;

        mic.current = new MicCapture();
        await mic.current.start((b64) => {
          if (mutedRef.current) return;
          session.current?.sendRealtimeInput({ audio: { data: b64, mimeType: "audio/pcm;rate=16000" } });
        });
        mic.current.setNoise(noise);
        meter.current = window.setInterval(() => {
          if (!mutedRef.current && (mic.current?.level() ?? 0) > VOICE_THRESHOLD) lastVoiceAt.current = performance.now();
        }, 40);

        setStatus("live");
        workspace.log({ actor: "system", status: "info", summary: `Live session opened (${j.model})` });
        s.sendClientContent({ turns: [{ role: "user", parts: [{ text: "(The founder has just opened VoiceOps AI.)" }] }], turnComplete: true });
      } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        setError(m.includes("Permission") || m.includes("NotAllowed") ? "Microphone permission was denied." : m);
        setStatus("error");
        mic.current?.stop();
      }
    },
    [noise, onMessage],
  );

  const sendText = useCallback((text: string) => {
    if (!session.current || !text.trim()) return;
    player.current?.flush();
    textSentAt.current = performance.now();
    userLine.current = null;
    const id = `user-${Date.now()}`;
    setLines((l) => [...l, { id, role: "user", text, lang: detectLang(text), typed: true }]);
    session.current.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true });
  }, []);

  // Human-in-the-loop: the approver's decision is executed here and fed back so the agent can say it aloud.
  const decide = useCallback((draft: Draft, approved: boolean) => {
    if (approved) workspace.execute(draft);
    else workspace.setDraftState(draft.id, "rejected");
    workspace.log({ actor: "human", status: approved ? "approved" : "rejected", summary: `${APPROVER} ${approved ? "approved" : "rejected"} ${draft.id}: ${draft.summary}` });
    session.current?.sendClientContent({
      turns: [
        {
          role: "user",
          parts: [{ text: `[Approval update] The ${APPROVER} ${approved ? "APPROVED" : "REJECTED"} ${draft.id} (${draft.summary}).${approved ? " It has been executed." : ""} Tell the founder in one sentence.` }],
        },
      ],
      turnComplete: true,
    });
  }, []);

  const setNoise = useCallback((v: number) => {
    setNoiseState(v);
    mic.current?.setNoise(v);
  }, []);

  const toggleMute = useCallback(() => {
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
    if (mutedRef.current) session.current?.sendRealtimeInput({ audioStreamEnd: true });
  }, []);

  useEffect(() => () => disconnect(), [disconnect]);

  return {
    status,
    error,
    lines,
    model,
    noise,
    muted,
    connect,
    disconnect,
    sendText,
    decide,
    setNoise,
    toggleMute,
    clearLines: () => setLines([]),
    micLevel: () => (mutedRef.current ? 0 : mic.current?.level() ?? 0),
    agentLevel: () => player.current?.level() ?? 0,
  };
}
