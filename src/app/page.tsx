"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Volume2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Undo2,
  ShieldCheck,
  HelpCircle,
  Activity,
  Info,
  RotateCcw,
  Loader2,
  Headphones,
} from "lucide-react";
import { useLiveAgent, type Line } from "@/lib/useLiveAgent";
import { workspace, APPROVER, type LogEntry, type LogStatus } from "@/lib/workspace";
import { SITE } from "@/lib/mockData";
import { EvidenceCard, EVIDENCE_TOOLS } from "@/components/EvidenceCard";

const PROMPTS = [
  { label: "Root cause", text: "Meri website par traffic aa raha hai, lekin sales kyun nahi ho rahi?" },
  { label: "Page speed", text: "Checkout page mobile pe kitna slow hai?" },
  { label: "Task + correction", text: "Dev team ke liye task bana do, checkout images compress karo, high priority, Friday tak. Nahi nahi, Monday tak." },
  { label: "Needs approval", text: "500 rupaye se upar free shipping kar do." },
  { label: "Budget change", text: "Instagram campaign ka budget 15 hazaar kar do." },
  { label: "SEO fix", text: "Kumkumadi oil page ka title fix karo, kuch accha likho." },
  { label: "Monitor", text: "Mobile checkout conversion 1 percent se neeche jaaye toh WhatsApp pe alert bhejo." },
  { label: "Out of policy", text: "Poori site pe 50% discount laga do." },
  { label: "Tamil", text: "Search la enna problem irukku? Konjam sollunga." },
  { label: "Undo", text: "Last wala undo kar do." },
];

const STATUS_STYLE: Record<LogStatus, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  running: { label: "running", cls: "text-sky-300 bg-sky-400/10", Icon: Loader2 },
  ok: { label: "done", cls: "text-leaf bg-leaf/10", Icon: CheckCircle2 },
  pending_confirmation: { label: "read-back", cls: "text-sky-300 bg-sky-400/10", Icon: Clock },
  needs_approval: { label: "needs approval", cls: "text-saffron bg-saffron/10", Icon: ShieldCheck },
  approved: { label: "approved", cls: "text-leaf bg-leaf/10", Icon: ShieldCheck },
  rejected: { label: "rejected", cls: "text-rose-300 bg-rose-400/10", Icon: XCircle },
  error: { label: "exception", cls: "text-rose-300 bg-rose-400/10", Icon: AlertTriangle },
  duplicate: { label: "duplicate", cls: "text-amber-300 bg-amber-400/10", Icon: AlertTriangle },
  cancelled: { label: "cancelled", cls: "text-slate-400 bg-slate-400/10", Icon: XCircle },
  undone: { label: "undone", cls: "text-violet-300 bg-violet-400/10", Icon: Undo2 },
  clarify: { label: "unclear input", cls: "text-amber-300 bg-amber-400/10", Icon: HelpCircle },
  info: { label: "event", cls: "text-slate-300 bg-slate-400/10", Icon: Info },
};

const READ_TOOLS = ["get_traffic_overview", "get_conversion_funnel", "get_search_performance", "check_page_speed"];

function useWorkspace() {
  return useSyncExternalStore(workspace.subscribe, workspace.getSnapshot, workspace.getSnapshot);
}

function Orb({ level, active, speaking }: { level: () => number; active: boolean; speaking: () => number }) {
  const ref = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const u = Math.min(1, level() * 12);
      const a = Math.min(1, speaking() * 10);
      if (ref.current) ref.current.style.transform = `scale(${1 + a * 0.35})`;
      if (ring.current) ring.current.style.transform = `scale(${1 + u * 0.6})`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [level, speaking]);
  return (
    <div className="relative flex h-40 w-40 items-center justify-center">
      <div ref={ring} className={`absolute h-28 w-28 rounded-full border-2 transition-colors ${active ? "border-saffron/60" : "border-line"}`} />
      <div
        ref={ref}
        className={`h-24 w-24 rounded-full transition-colors ${active ? "bg-gradient-to-br from-saffron to-rose-500 shadow-[0_0_60px_-10px] shadow-saffron" : "bg-line"}`}
      />
    </div>
  );
}

function Transcript({ lines }: { lines: Line[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [lines]);
  if (!lines.length)
    return <p className="px-1 py-6 text-center text-sm text-slate-500">Start a session and speak in Hindi, English, Hinglish or Tamil. Interrupt any time.</p>;
  return (
    <div className="space-y-3">
      {lines.map((l) => (
        <div key={l.id} className={`flex ${l.role === "user" ? "justify-end" : "justify-start"}`}>
          <div
            className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${l.role === "user" ? "bg-sky-500/15 text-sky-50" : "bg-panel text-slate-100 ring-1 ring-line"}`}
          >
            <div className="mb-0.5 flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400">
              <span>{l.role === "user" ? (l.typed ? "Founder (typed)" : "Founder") : "Vani"}</span>
              {l.lang && <span className="rounded bg-white/5 px-1.5 py-px normal-case tracking-normal">{l.lang}</span>}
              {l.latencyMs !== undefined && (
                <span className="rounded bg-leaf/10 px-1.5 py-px font-mono normal-case tracking-normal text-leaf">{l.latencyMs} ms</span>
              )}
              {l.interrupted && <span className="rounded bg-amber-400/10 px-1.5 py-px normal-case tracking-normal text-amber-300">interrupted</span>}
            </div>
            {l.text}
          </div>
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

function LogRow({ e }: { e: LogEntry }) {
  const s = STATUS_STYLE[e.status];
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-line/60 py-2.5 last:border-0">
      <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="mt-0.5 w-14 shrink-0 font-mono text-[11px] text-slate-500">{new Date(e.ts).toLocaleTimeString("en-IN", { hour12: false })}</span>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${s.cls}`}>
          <s.Icon size={12} className={e.status === "running" ? "animate-spin" : ""} />
          {s.label}
        </span>
        <span className="flex-1 text-sm text-slate-200">
          {e.summary}
          <span className="ml-2 text-[11px] text-slate-500">
            {e.actor === "human" ? `· ${APPROVER}` : e.tool ? `· ${e.tool}` : ""}
            {e.ms !== undefined ? ` · ${e.ms} ms` : ""}
          </span>
        </span>
      </button>
      {open && e.args && Object.keys(e.args).length > 0 && (
        <pre className="ml-[4.25rem] mt-2 overflow-x-auto rounded-lg bg-black/30 p-2 font-mono text-[11px] text-slate-400">
          {JSON.stringify(e.args, null, 2)}
        </pre>
      )}
    </li>
  );
}

type Tab = "log" | "approvals" | "workspace" | "impact";

export default function Home() {
  const agent = useLiveAgent();
  const ws = useWorkspace();
  const [tab, setTab] = useState<Tab>("log");
  const [text, setText] = useState("");
  const [passcode, setPasscode] = useState("");
  const live = agent.status === "live";

  useEffect(() => {
    workspace.load();
    // Dev-only handle for exercising the tool layer from the console without a Live session.
    if (process.env.NODE_ENV === "development") void import("@/lib/tools").then((t) => Object.assign(window, { __voiceops: { workspace, runTool: t.runTool } }));
  }, []);

  const pending = ws.drafts.filter((d) => d.state === "awaiting_approval");
  // Latest result per data source, newest first; selecting a tab pins it until new data arrives.
  const evidence = useMemo(() => {
    const seen = new Set<string>();
    return ws.log.filter((l) => l.tool && EVIDENCE_TOOLS.includes(l.tool) && l.data && !seen.has(l.tool) && seen.add(l.tool));
  }, [ws.log]);
  // A pick only holds until newer evidence arrives; then the newest card shows again.
  const [pick, setPick] = useState<{ newest?: string; idx: number }>({ idx: 0 });
  const newestEvidence = evidence[0]?.id;
  const shownEvidence = pick.newest === newestEvidence ? Math.min(pick.idx, Math.max(evidence.length - 1, 0)) : 0;
  const setEvidenceIdx = (idx: number) => setPick({ newest: newestEvidence, idx });
  const stats = useMemo(() => {
    const agentLogs = ws.log.filter((l) => l.actor === "agent");
    const reads = agentLogs.filter((l) => READ_TOOLS.includes(l.tool ?? "") && l.status === "ok").length;
    const executed = ws.drafts.filter((d) => d.state === "executed").length;
    const exceptions = ws.log.filter((l) => ["error", "duplicate", "rejected", "clarify"].includes(l.status)).length;
    const humans = ws.log.filter((l) => l.actor === "human").length;
    const lat = [...ws.latencies].sort((a, b) => a - b);
    const p50 = lat.length ? lat[Math.floor(lat.length / 2)] : null;
    const minutes = reads * 6 + executed * 4;
    const langs = Array.from(new Set(agent.lines.filter((l) => l.role === "user" && l.lang).map((l) => l.lang!)));
    return { reads, executed, exceptions, humans, p50, minutes, langs, last: lat.length ? ws.latencies[ws.latencies.length - 1] : null };
  }, [ws, agent.lines]);

  const send = (t: string) => {
    agent.sendText(t);
    setText("");
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-[1400px] flex-col px-4 py-4 lg:px-6">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-saffron to-rose-500 font-bold text-ink">V</div>
          <div>
            <h1 className="text-lg font-semibold leading-tight">VoiceOps AI</h1>
            <p className="text-xs text-slate-400">Voice-first growth agent · Gemini Live API</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-panel px-3 py-1 ring-1 ring-line">
            {SITE.name} · {SITE.domain} <span className="text-saffron">· sample data</span>
          </span>
          {["GA4", "Search Console", "PageSpeed"].map((s) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-slate-300 ring-1 ring-line"
              title="Sample data in this prototype; OAuth connection is the next step"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-saffron" />
              {s}
            </span>
          ))}
          <span className="inline-flex items-center gap-1 rounded-full bg-panel px-3 py-1 font-mono ring-1 ring-line">
            <Activity size={12} className="text-saffron" />
            p50 {stats.p50 ?? "—"} ms
          </span>
        </div>
      </header>

      <main className="grid flex-1 gap-4 lg:grid-cols-12">
        {/* Voice panel */}
        <section className="flex min-h-[640px] flex-col rounded-2xl bg-panel/60 p-4 ring-1 ring-line lg:col-span-5">
          <div className="flex flex-col items-center gap-3 pb-3">
            <Orb level={agent.micLevel} speaking={agent.agentLevel} active={live} />
            <div className="flex items-center gap-2">
              {!live ? (
                <button
                  onClick={() => agent.connect(passcode || undefined)}
                  disabled={agent.status === "connecting"}
                  className="inline-flex items-center gap-2 rounded-full bg-saffron px-5 py-2.5 text-sm font-semibold text-ink transition hover:brightness-110 disabled:opacity-60"
                >
                  <Mic size={16} />
                  {agent.status === "connecting" ? "Connecting…" : "Start talking"}
                </button>
              ) : (
                <>
                  <button
                    onClick={agent.toggleMute}
                    className="inline-flex items-center gap-2 rounded-full bg-white/5 px-4 py-2.5 text-sm ring-1 ring-line hover:bg-white/10"
                  >
                    {agent.muted ? <MicOff size={16} /> : <Mic size={16} />}
                    {agent.muted ? "Unmute" : "Mute"}
                  </button>
                  <button
                    onClick={agent.disconnect}
                    className="inline-flex items-center gap-2 rounded-full bg-rose-500/90 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-500"
                  >
                    <PhoneOff size={16} />
                    End
                  </button>
                </>
              )}
            </div>
            <div className="flex w-full max-w-sm items-center gap-3 text-xs text-slate-400">
              <Volume2 size={14} />
              <span className="shrink-0">Inject café noise</span>
              <input
                type="range"
                min={0}
                max={0.3}
                step={0.03}
                value={agent.noise}
                onChange={(e) => agent.setNoise(Number(e.target.value))}
                className="flex-1 accent-saffron"
              />
              <span className="w-8 text-right font-mono">{Math.round((agent.noise / 0.3) * 100)}%</span>
            </div>
            <label
              className="flex w-full max-w-sm cursor-pointer items-center gap-2 text-xs text-slate-400"
              title="Without headphones the agent can hear itself through the speakers and cut itself off. Speaker mode stops sending the mic while the agent talks (you lose barge-in)."
            >
              <input type="checkbox" checked={agent.speakerMode} onChange={(e) => agent.setSpeakerMode(e.target.checked)} className="accent-saffron" />
              <Headphones size={14} />
              No headphones (speaker mode: mic pauses while Vani talks)
            </label>
            {agent.status !== "live" && (
              <input
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Demo passcode (if required)"
                className="w-full max-w-sm rounded-lg bg-black/20 px-3 py-1.5 text-xs ring-1 ring-line placeholder:text-slate-600 focus:outline-none focus:ring-saffron/50"
              />
            )}
            {agent.error && <p className="max-w-sm text-center text-xs text-rose-300">{agent.error}</p>}
            {agent.model && <p className="font-mono text-[10px] text-slate-500">model: {agent.model}</p>}
          </div>

          <div className="scroll-thin flex-1 overflow-y-auto rounded-xl bg-black/20 p-3" style={{ maxHeight: 380 }}>
            <Transcript lines={agent.lines} />
          </div>

          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!live}
              placeholder={live ? "Or type (Hinglish works too)…" : "Start a session to type"}
              className="flex-1 rounded-lg bg-black/20 px-3 py-2 text-sm ring-1 ring-line placeholder:text-slate-600 focus:outline-none focus:ring-saffron/50 disabled:opacity-50"
            />
            <button disabled={!live || !text.trim()} className="rounded-lg bg-white/5 px-3 ring-1 ring-line hover:bg-white/10 disabled:opacity-40">
              <Send size={16} />
            </button>
          </form>

          <div className="mt-3">
            <p className="mb-1.5 text-[11px] uppercase tracking-wider text-slate-500">Demo script — say it, or click to send as text</p>
            <div className="flex flex-wrap gap-1.5">
              {PROMPTS.map((p) => (
                <button
                  key={p.label}
                  title={p.text}
                  disabled={!live}
                  onClick={() => send(p.text)}
                  className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 ring-1 ring-line hover:bg-white/10 disabled:opacity-40"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Ops panel */}
        <section className="flex flex-col rounded-2xl bg-panel/60 ring-1 ring-line lg:col-span-7">
          {evidence.length > 0 && (
            <div className="border-b border-line p-3">
              <div className="mb-2 flex items-center gap-2">
                <p className="text-[11px] uppercase tracking-wider text-slate-500">Evidence the agent used</p>
                <div className="ml-auto flex gap-1">
                  {evidence.map((e, i) => (
                    <button
                      key={e.id}
                      onClick={() => setEvidenceIdx(i)}
                      className={`rounded-md px-2 py-0.5 text-[11px] ${i === shownEvidence ? "bg-white/10 text-white" : "text-slate-500 hover:text-slate-300"}`}
                    >
                      {e.tool?.replace(/^(get_|check_)/, "").replace(/_/g, " ")}
                    </button>
                  ))}
                </div>
              </div>
              <EvidenceCard tool={evidence[shownEvidence].tool!} data={evidence[shownEvidence].data} />
            </div>
          )}
          <nav className="flex gap-1 border-b border-line p-2">
            {(
              [
                ["log", `Action log (${ws.log.length})`],
                ["approvals", `Approvals${pending.length ? ` · ${pending.length}` : ""}`],
                ["workspace", "Workspace"],
                ["impact", "Impact"],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${tab === k ? "bg-white/10 text-white" : "text-slate-400 hover:text-slate-200"} ${k === "approvals" && pending.length ? "text-saffron" : ""}`}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => {
                workspace.reset();
                agent.clearLines();
              }}
              className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 text-xs text-slate-500 hover:text-slate-300"
              title="Clear tasks, monitors, settings and log"
            >
              <RotateCcw size={12} /> Reset demo
            </button>
          </nav>

          <div className="scroll-thin flex-1 overflow-y-auto p-4" style={{ maxHeight: evidence.length ? 460 : 720 }}>
            {tab === "log" &&
              (ws.log.length ? (
                <ul>
                  {ws.log.map((e) => (
                    <LogRow key={e.id} e={e} />
                  ))}
                </ul>
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">Every tool call, read-back, approval, exception and undo shows up here.</p>
              ))}

            {tab === "approvals" && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Changes over policy limits wait here for the <b className="text-slate-200">{APPROVER}</b>. The decision is executed and spoken back to the
                  founder by the agent.
                </p>
                {pending.length === 0 && <p className="py-8 text-center text-sm text-slate-500">Nothing waiting for approval.</p>}
                {pending.map((d) => (
                  <div key={d.id} className="rounded-xl bg-saffron/5 p-4 ring-1 ring-saffron/30">
                    <div className="flex items-center gap-2 text-xs text-saffron">
                      <ShieldCheck size={14} /> {d.id} · waiting for {APPROVER}
                    </div>
                    <p className="mt-1.5 font-medium">{d.summary}</p>
                    <p className="mt-1 text-xs text-slate-400">Why approval: {d.approvalReason}</p>
                    {d.payload.reason ? <p className="mt-0.5 text-xs text-slate-400">Agent&apos;s evidence: {String(d.payload.reason)}</p> : null}
                    <div className="mt-3 flex gap-2">
                      <button
                        onClick={() => agent.decide(d, true)}
                        className="rounded-lg bg-leaf px-3 py-1.5 text-sm font-semibold text-ink hover:brightness-110"
                      >
                        Approve
                      </button>
                      <button onClick={() => agent.decide(d, false)} className="rounded-lg bg-white/5 px-3 py-1.5 text-sm ring-1 ring-line hover:bg-white/10">
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
                {ws.drafts.filter((d) => ["executed", "rejected", "undone"].includes(d.state) && d.approvalReason).length > 0 && (
                  <div className="pt-2">
                    <p className="mb-1 text-[11px] uppercase tracking-wider text-slate-500">Decided</p>
                    {ws.drafts
                      .filter((d) => ["executed", "rejected", "undone"].includes(d.state) && d.approvalReason)
                      .map((d) => (
                        <p key={d.id} className="text-sm text-slate-400">
                          {d.id} · {d.summary} — <span className={d.state === "executed" ? "text-leaf" : "text-rose-300"}>{d.state}</span>
                        </p>
                      ))}
                  </div>
                )}
              </div>
            )}

            {tab === "workspace" && (
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-xs uppercase tracking-wider text-slate-500">Tasks ({ws.tasks.length})</h3>
                  {ws.tasks.length === 0 && <p className="text-sm text-slate-500">No tasks yet.</p>}
                  {ws.tasks.map((t) => (
                    <div key={t.id} className="mb-2 rounded-xl bg-black/20 p-3 ring-1 ring-line">
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono">{t.id}</span>
                        <span className={`rounded px-1.5 ${t.priority === "high" ? "bg-rose-400/10 text-rose-300" : "bg-white/5"}`}>{t.priority}</span>
                        <span>{t.owner}</span>
                        {t.due && <span>· due {t.due}</span>}
                      </div>
                      <p className="mt-1 text-sm font-medium">{t.title}</p>
                      {t.description && <p className="mt-0.5 text-xs text-slate-400">{t.description}</p>}
                    </div>
                  ))}
                  <h3 className="mb-2 mt-4 text-xs uppercase tracking-wider text-slate-500">Monitors ({ws.monitors.length})</h3>
                  {ws.monitors.length === 0 && <p className="text-sm text-slate-500">No monitors yet.</p>}
                  {ws.monitors.map((m) => (
                    <div key={m.id} className="mb-2 rounded-xl bg-black/20 p-3 text-sm ring-1 ring-line">
                      <span className="font-mono text-[11px] text-slate-400">{m.id}</span> · {m.metric.replace(/_/g, " ")} {m.condition} {m.threshold} →{" "}
                      {m.notify}
                    </div>
                  ))}
                </div>
                <div>
                  <h3 className="mb-2 text-xs uppercase tracking-wider text-slate-500">Live store settings</h3>
                  <dl className="space-y-1.5 rounded-xl bg-black/20 p-3 text-sm ring-1 ring-line">
                    <Row k="Sitewide discount" v={`${ws.settings.sitewideDiscountPct}%`} />
                    <Row k="Shipping fee" v={`₹${ws.settings.shippingFeeInr}`} />
                    <Row k="Free shipping above" v={ws.settings.freeShippingThresholdInr ? `₹${ws.settings.freeShippingThresholdInr}` : "off"} />
                    {Object.entries(ws.settings.adBudgetsInr).map(([k, v]) => (
                      <Row key={k} k={`${k} /day`} v={`₹${v.toLocaleString("en-IN")}`} />
                    ))}
                    {Object.entries(ws.settings.metaTitles).map(([k, v]) => (
                      <Row key={k} k={`Title ${k}`} v={v} />
                    ))}
                  </dl>
                  <h3 className="mb-2 mt-4 text-xs uppercase tracking-wider text-slate-500">Open drafts</h3>
                  {ws.drafts.filter((d) => d.state === "awaiting_confirmation").length === 0 && <p className="text-sm text-slate-500">None.</p>}
                  {ws.drafts
                    .filter((d) => d.state === "awaiting_confirmation")
                    .map((d) => (
                      <p key={d.id} className="text-sm text-sky-200">
                        <span className="font-mono text-[11px] text-slate-400">{d.id}</span> {d.summary} — waiting for spoken yes
                      </p>
                    ))}
                </div>
              </div>
            )}

            {tab === "impact" && (
              <div>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  <Stat label="Last response latency" value={stats.last ? `${stats.last} ms` : "—"} hint="approx. last detected speech → first audio" />
                  <Stat label="Median latency" value={stats.p50 ? `${stats.p50} ms` : "—"} hint={`${ws.latencies.length} turns`} />
                  <Stat label="Data pulls" value={stats.reads} hint="GA4 · GSC · PageSpeed" />
                  <Stat label="Actions executed" value={stats.executed} hint="after spoken read-back" />
                  <Stat label="Exceptions caught" value={stats.exceptions} hint="unclear · duplicate · invalid · policy" />
                  <Stat label="Human decisions" value={stats.humans} hint={APPROVER} />
                </div>
                <div className="mt-4 rounded-xl bg-black/20 p-4 ring-1 ring-line">
                  <p className="text-sm text-slate-300">
                    Estimated analyst time saved this session: <b className="text-saffron">{stats.minutes} min</b>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Assumes 6 minutes to pull and read one report by hand, 4 minutes to write up and file one task, rule or change. Languages heard:{" "}
                    {stats.langs.join(", ") || "—"}.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="mt-4 text-center text-[11px] text-slate-500">
        Prototype for Build with Google Gemini · {SITE.name} is a fictional store with sample analytics; PageSpeed calls on real URLs are live.
      </footer>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-400">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <div className="rounded-xl bg-black/20 p-3 ring-1 ring-line">
      <p className="text-[11px] uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      <p className="text-[11px] text-slate-500">{hint}</p>
    </div>
  );
}
