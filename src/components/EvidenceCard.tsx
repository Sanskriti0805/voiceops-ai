// Renders the data behind the agent's last answer, so viewers can check its
// reasoning against the numbers it actually pulled.

type Any = Record<string, unknown>;

const n = (v: unknown) => Number(v ?? 0);
const inr = (v: unknown) => `₹${n(v).toLocaleString("en-IN")}`;

function Funnel({ d }: { d: Any }) {
  const steps = (d.steps as { step: string; users: number }[]) ?? [];
  const max = steps[0]?.users || 1;
  const drop = d.biggest_drop as Any | undefined;
  return (
    <div>
      <div className="space-y-1">
        {steps.map((s, i) => {
          const prev = steps[i - 1]?.users;
          const lost = prev ? Math.round((1 - s.users / prev) * 100) : 0;
          const worst = drop && s.step === drop.to;
          return (
            <div key={s.step} className="flex items-center gap-2 text-xs">
              <span className="w-28 shrink-0 text-slate-400">{s.step}</span>
              <div className="h-4 flex-1 rounded bg-white/5">
                <div className={`h-4 rounded ${worst ? "bg-rose-400/80" : "bg-saffron/70"}`} style={{ width: `${(s.users / max) * 100}%` }} />
              </div>
              <span className="w-14 text-right font-mono text-slate-300">{s.users.toLocaleString("en-IN")}</span>
              <span className={`w-10 text-right font-mono ${worst ? "text-rose-300" : "text-slate-500"}`}>{i ? `-${lost}%` : ""}</span>
            </div>
          );
        })}
      </div>
      {drop && (
        <p className="mt-2 text-xs text-rose-200">
          Biggest leak: {String(drop.from)} → {String(drop.to)}, {n(drop.drop_pct)}% lost (mobile {n(drop.mobile_drop_pct)}%, desktop {n(drop.desktop_drop_pct)}
          %)
        </p>
      )}
    </div>
  );
}

function Traffic({ d }: { d: Any }) {
  const ch = (d.channels as Any[]) ?? [];
  const max = Math.max(...ch.map((c) => n(c.sessions)), 1);
  return (
    <div>
      <div className="mb-2 grid grid-cols-3 gap-2 text-center">
        <Kpi k="Sessions" v={n(d.sessions).toLocaleString("en-IN")} s={String(d.sessions_change_vs_prev_period ?? "")} />
        <Kpi
          k="Conversion"
          v={`${n(d.conversion_rate_pct)}%`}
          s={`was ${n(d.prev_conversion_rate_pct)}%`}
          bad={n(d.conversion_rate_pct) < n(d.prev_conversion_rate_pct)}
        />
        <Kpi k="Revenue" v={inr(d.revenue_inr)} s={`${n(d.orders)} orders`} />
      </div>
      {ch.map((c) => (
        <div key={String(c.channel)} className="flex items-center gap-2 py-0.5 text-xs">
          <span className="w-40 shrink-0 truncate text-slate-400">{String(c.channel)}</span>
          <div className="h-3 flex-1 rounded bg-white/5">
            <div className="h-3 rounded bg-sky-400/60" style={{ width: `${(n(c.sessions) / max) * 100}%` }} />
          </div>
          <span className={`w-12 text-right font-mono ${n(c.conversion_rate_pct) < 1 ? "text-rose-300" : "text-slate-300"}`}>{n(c.conversion_rate_pct)}%</span>
          <span className="w-12 text-right font-mono text-slate-500">{String(c.change ?? "")}</span>
        </div>
      ))}
      <p className="mt-1 text-[10px] text-slate-500">bar = sessions · number = conversion rate · change vs previous period</p>
    </div>
  );
}

function Speed({ d }: { d: Any }) {
  const score = n(d.performance_score);
  const tone = score < 50 ? "text-rose-300 ring-rose-400/50" : score < 90 ? "text-amber-300 ring-amber-400/50" : "text-leaf ring-leaf/50";
  return (
    <div className="flex gap-4">
      <div className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-xl font-semibold ring-4 ${tone}`}>{score}</div>
      <div className="text-xs">
        <p className="text-slate-300">
          {String(d.page)} · {String(d.strategy)} · LCP <b>{n(d.lcp_s)}s</b> · CLS {n(d.cls)} · TBT {n(d.total_blocking_time_ms)} ms
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-400">
          {((d.opportunities as string[]) ?? []).map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Search({ d }: { d: Any }) {
  const q = (d.queries as Any[]) ?? [];
  const issues = (d.issues as Any[]) ?? [];
  return (
    <div className="text-xs">
      <table className="w-full">
        <thead className="text-left text-slate-500">
          <tr>
            <th className="font-normal">Query</th>
            <th className="text-right font-normal">Pos</th>
            <th className="text-right font-normal">CTR</th>
            <th className="text-right font-normal">Clicks</th>
          </tr>
        </thead>
        <tbody>
          {q.map((r) => (
            <tr key={String(r.query)} className="border-t border-line/50">
              <td className="py-0.5 text-slate-300">{String(r.query)}</td>
              <td className="text-right font-mono">{n(r.position)}</td>
              <td className={`text-right font-mono ${n(r.position) < 5 && n(r.ctr_pct) < 2 ? "text-rose-300" : ""}`}>{n(r.ctr_pct)}%</td>
              <td className="text-right font-mono text-slate-400">{n(r.clicks).toLocaleString("en-IN")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {issues.map((i) => (
        <p key={String(i.page)} className="mt-1.5 text-amber-200">
          {String(i.page)}: {String(i.problem)}
        </p>
      ))}
    </div>
  );
}

function Kpi({ k, v, s, bad }: { k: string; v: string; s: string; bad?: boolean }) {
  return (
    <div className="rounded-lg bg-black/20 p-2">
      <p className="text-[10px] uppercase tracking-wider text-slate-500">{k}</p>
      <p className={`text-base font-semibold ${bad ? "text-rose-300" : ""}`}>{v}</p>
      <p className="text-[10px] text-slate-500">{s}</p>
    </div>
  );
}

const TITLES: Record<string, string> = {
  get_conversion_funnel: "Checkout funnel",
  get_traffic_overview: "Traffic by channel",
  check_page_speed: "PageSpeed Insights",
  get_search_performance: "Search Console",
};

export const EVIDENCE_TOOLS = Object.keys(TITLES);

export function EvidenceCard({ tool, data }: { tool: string; data: unknown }) {
  const d = (data ?? {}) as Any;
  return (
    <div className="rounded-xl bg-black/20 p-3 ring-1 ring-line">
      <div className="mb-2 flex items-baseline justify-between">
        <p className="text-xs font-medium text-slate-200">{TITLES[tool] ?? tool}</p>
        <p className="text-[10px] text-slate-500">
          {String(d.source ?? "")} {d.period ? `· ${String(d.period).replace(/_/g, " ")}` : ""}
        </p>
      </div>
      {tool === "get_conversion_funnel" && <Funnel d={d} />}
      {tool === "get_traffic_overview" && <Traffic d={d} />}
      {tool === "check_page_speed" && <Speed d={d} />}
      {tool === "get_search_performance" && <Search d={d} />}
    </div>
  );
}
