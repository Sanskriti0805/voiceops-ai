import { Behavior, EndSensitivity, Modality, StartSensitivity, type LiveConnectConfig } from "@google/genai";
import { SYSTEM_INSTRUCTION } from "./prompt";
import { functionDeclarations } from "./tools";

// One session config, used in two places:
//  - the server bakes it into the ephemeral token (liveConnectConstraints.config). With a
//    constrained token the Live API takes setup from the token and ignores the client's, so
//    the prompt, tools and voice must live here or they are silently dropped;
//  - the client sends the same config, which is harmless and keeps local typing honest.

// Models tried in order when a session fails to open. Override with LIVE_MODEL="a,b,c".
export const DEFAULT_MODELS = ["gemini-4-live", "gemini-3.8-live", "gemini-3.1-flash-live-preview"];

export const liveConfig: LiveConnectConfig = {
  responseModalities: [Modality.AUDIO],
  systemInstruction: SYSTEM_INSTRUCTION,
  // 3.8+ runs tools NON_BLOCKING by default, so the model would keep talking before the data
  // or the write came back. Every tool here feeds what the agent says next, so it must wait.
  tools: [{ functionDeclarations: functionDeclarations.map((f) => ({ ...f, behavior: Behavior.BLOCKING })) }],
  inputAudioTranscription: {},
  outputAudioTranscription: {},
  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
  realtimeInputConfig: {
    automaticActivityDetection: {
      // LOW start: steady café noise shouldn't count as a barge-in.
      // LOW end: tolerate the mid-sentence pauses common in Hindi and Tamil speech.
      startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
      endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
      prefixPaddingMs: 300,
      silenceDurationMs: 700,
    },
  },
  // Audio sessions cap at ~15 min without compression; a demo shouldn't hit the wall.
  contextWindowCompression: { slidingWindow: {} },
  sessionResumption: {},
};
