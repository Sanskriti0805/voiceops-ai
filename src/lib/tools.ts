import { Type, type FunctionDeclaration } from "@google/genai";
import { getFunnel, getSearch, getTraffic, getCachedPagespeed, type Period } from "./mockData";
import { workspace, TEAM, APPROVER, type Draft } from "./workspace";

// Every tool returns {status, retryable, message, data?} so the model can tell
// success, a policy stop and a retryable failure apart.
export interface ToolResult {
  status: "ok" | "pending_confirmation" | "needs_approval" | "error" | "duplicate" | "cancelled" | "rejected";
  retryable: boolean;
  message: string;
  data?: unknown;
}

const period = {
  type: Type.STRING,
  enum: ["last_7_days", "last_28_days"],
  description: "Reporting window. Default last_7_days for traffic/funnel, last_28_days for search.",
};

export const METRICS = [
  "mobile_checkout_conversion_rate",
  "overall_conversion_rate",
  "shipping_step_drop_off",
  "daily_sessions",
  "daily_revenue_inr",
  "checkout_lcp_seconds",
  "organic_clicks",
];
const NOTIFY = ["WhatsApp", "Email", "Slack"];
const ACTIONS = ["apply_sitewide_discount", "set_free_shipping_threshold", "change_ad_budget", "update_meta_title"];

export const functionDeclarations: FunctionDeclaration[] = [
  {
    name: "get_traffic_overview",
    description: "Website traffic from Google Analytics: sessions, conversion rate, revenue, and breakdown by channel and device.",
    parameters: { type: Type.OBJECT, properties: { period } },
  },
  {
    name: "get_conversion_funnel",
    description: "Checkout funnel from landing to purchase with drop-off at each step, the biggest drop, and observations about why.",
    parameters: {
      type: Type.OBJECT,
      properties: { period, device: { type: Type.STRING, enum: ["all", "mobile", "desktop"] } },
    },
  },
  {
    name: "get_search_performance",
    description: "Google Search Console: top queries with clicks, impressions, CTR, position, and detected SEO issues.",
    parameters: { type: Type.OBJECT, properties: { period } },
  },
  {
    name: "check_page_speed",
    description: "PageSpeed Insights for one page: performance score, LCP, CLS, blocking time and top fixes. Path like /checkout or a full https URL.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        page: { type: Type.STRING, description: "Path on the connected site (e.g. /checkout) or a full https URL." },
        strategy: { type: Type.STRING, enum: ["mobile", "desktop"] },
      },
      required: ["page"],
    },
  },
  {
    name: "draft_task",
    description:
      "Draft an improvement task for the team. Does NOT save it: returns a draft id that you must read back to the user and only save with confirm_action after they say yes.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        description: { type: Type.STRING, description: "What to do and the evidence (numbers) behind it." },
        owner: { type: Type.STRING, enum: TEAM },
        priority: { type: Type.STRING, enum: ["high", "medium", "low"] },
        due: { type: Type.STRING, description: "Optional due date in plain words, e.g. 'this Friday'." },
      },
      required: ["title", "owner", "priority"],
    },
  },
  {
    name: "draft_monitor",
    description: "Draft a monitoring rule that alerts when a metric crosses a threshold. Returns a draft id; save with confirm_action after the user agrees.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        metric: { type: Type.STRING, enum: METRICS },
        condition: { type: Type.STRING, enum: ["below", "above"] },
        threshold: { type: Type.NUMBER },
        notify: { type: Type.STRING, enum: NOTIFY },
      },
      required: ["metric", "condition", "threshold", "notify"],
    },
  },
  {
    name: "draft_business_action",
    description:
      "Draft a change to the live store: apply_sitewide_discount (value = percent), set_free_shipping_threshold (value = rupees), change_ad_budget (target = campaign name, value = new daily rupees), update_meta_title (target = page path, value = new title). Returns a draft id; execute with confirm_action after the user agrees. Some changes need manager approval.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, enum: ACTIONS },
        target: { type: Type.STRING, description: "Campaign name or page path, when the action needs one." },
        value: { type: Type.STRING, description: "Percent, rupee amount, or the new title text." },
        reason: { type: Type.STRING, description: "One line of evidence for the change." },
      },
      required: ["action", "value"],
    },
  },
  {
    name: "confirm_action",
    description: "Execute a draft ONLY after the user has explicitly confirmed the read-back (yes / haan / kar do / theek hai). Never call it on your own.",
    parameters: {
      type: Type.OBJECT,
      properties: { draft_id: { type: Type.STRING } },
      required: ["draft_id"],
    },
  },
  {
    name: "cancel_action",
    description: "Discard a draft the user rejected or corrected. Then draft again with the corrected details if they gave any.",
    parameters: {
      type: Type.OBJECT,
      properties: { draft_id: { type: Type.STRING }, reason: { type: Type.STRING } },
      required: ["draft_id"],
    },
  },
  {
    name: "undo_last_action",
    description: "Revert the most recently executed action (task, monitor or store change) when the user asks to undo.",
    parameters: { type: Type.OBJECT, properties: {} },
  },
  {
    name: "flag_unclear_input",
    description:
      "Call this whenever you are not confident what the user said or meant (noise, cut-off speech, ambiguous name or number) BEFORE asking them to repeat or clarify. It logs the exception for the dashboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        heard: { type: Type.STRING, description: "What you think you heard." },
        reason: { type: Type.STRING, enum: ["background_noise", "ambiguous", "incomplete", "out_of_scope"] },
      },
      required: ["heard", "reason"],
    },
  },
];

const ok = (message: string, data?: unknown): ToolResult => ({ status: "ok", retryable: false, message, data });
const err = (message: string, retryable = true): ToolResult => ({ status: "error", retryable, message });
const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
const asPeriod = (p: unknown): Period | undefined => (p === "last_7_days" || p === "last_28_days" ? p : undefined);

function words(s: string) {
  return new Set(
    normalise(s)
      .split(" ")
      .filter((w) => [...w].length > 2),
  );
}
function similar(a: string, b: string) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return false;
  let hit = 0;
  A.forEach((w) => B.has(w) && hit++);
  return hit >= 2 && hit / Math.min(A.size, B.size) >= 0.6;
}

// Policy: which store changes the agent may execute on the founder's word alone,
// which must go to a human approver, and which are refused outright.
function policyFor(payload: Record<string, unknown>): { verdict: "allow" | "approval" | "refuse"; reason?: string } {
  const s = workspace.state.settings;
  const value = Number(payload.value);
  switch (payload.action) {
    case "apply_sitewide_discount":
      if (value > 40) return { verdict: "refuse", reason: "Discounts above 40% are outside company policy." };
      if (value > 10) return { verdict: "approval", reason: `Discount of ${value}% exceeds the 10% self-serve limit.` };
      return { verdict: "allow" };
    case "set_free_shipping_threshold":
      return { verdict: "approval", reason: "Free-shipping changes affect margin on every order." };
    case "change_ad_budget": {
      const current = s.adBudgetsInr[String(payload.target)] ?? 0;
      const delta = Math.abs(value - current);
      if (delta > 5000 || (current > 0 && delta / current > 0.5))
        return { verdict: "approval", reason: `Budget change of ₹${delta.toLocaleString("en-IN")}/day exceeds the ₹5,000 or 50% limit.` };
      return { verdict: "allow" };
    }
    default:
      return { verdict: "allow" };
  }
}

function validateBusinessAction(a: Record<string, unknown>): string | null {
  const v = a.value;
  if (!ACTIONS.includes(String(a.action))) return `Unknown action. Use one of: ${ACTIONS.join(", ")}.`;
  if (a.action === "update_meta_title") {
    if (!a.target) return "Which page? Give the page path.";
    if (String(v).length > 60) return `Title is ${String(v).length} characters; keep it under 60 so Google does not truncate it. Shorten and draft again.`;
    return null;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return `"${v}" is not a valid number. Ask the user for the amount.`;
  if (a.action === "change_ad_budget") {
    const campaigns = Object.keys(workspace.state.settings.adBudgetsInr);
    if (!campaigns.includes(String(a.target))) return `Unknown campaign "${a.target}". Campaigns: ${campaigns.join(", ")}. Confirm which one with the user.`;
  }
  return null;
}

function describeAction(a: Record<string, unknown>) {
  const s = workspace.state.settings;
  switch (a.action) {
    case "apply_sitewide_discount":
      return `Apply a ${a.value}% sitewide discount (currently ${s.sitewideDiscountPct}%)`;
    case "set_free_shipping_threshold":
      return `Free shipping on orders above ₹${a.value} (currently ₹${s.shippingFeeInr} fee on every order)`;
    case "change_ad_budget":
      return `Change "${a.target}" daily budget from ₹${s.adBudgetsInr[String(a.target)]} to ₹${a.value}`;
    case "update_meta_title":
      return `Change meta title of ${a.target} to "${a.value}"`;
    default:
      return String(a.action);
  }
}

async function pagespeed(page: string, strategy: "mobile" | "desktop"): Promise<ToolResult> {
  const isUrl = /^https?:\/\//i.test(page);
  if (!isUrl) {
    const hit = getCachedPagespeed(page.startsWith("/") ? page : `/${page}`, strategy);
    return hit ? ok("PageSpeed result.", hit) : err(`No PageSpeed data for ${page}. Known pages: /, /checkout, /products/kumkumadi-oil.`, false);
  }
  try {
    const r = await fetch(`/api/pagespeed?url=${encodeURIComponent(page)}&strategy=${strategy}`);
    const j = await r.json();
    if (!r.ok) return err(j.error ?? "PageSpeed request failed.");
    return ok("Live PageSpeed Insights result.", j);
  } catch {
    return err("PageSpeed Insights did not respond. Offer to try again.");
  }
}

function draftResult(d: Draft, extra = ""): ToolResult {
  return {
    status: "pending_confirmation",
    retryable: false,
    message: `Draft ${d.id} created, NOT executed. Read this back to the user in their language and ask for a yes: "${d.summary}". ${extra}`.trim(),
    data: { draft_id: d.id, summary: d.summary },
  };
}

export interface ToolContext {
  // When the user last spoke or typed. A draft can only be confirmed by input that came after it.
  lastUserInputAt: number;
}

export async function runTool(name: string, args: Record<string, unknown>, ctx: ToolContext = { lastUserInputAt: Infinity }): Promise<ToolResult> {
  switch (name) {
    case "get_traffic_overview":
      return ok("Traffic overview.", getTraffic(asPeriod(args.period)));
    case "get_conversion_funnel":
      return ok("Funnel.", getFunnel(asPeriod(args.period), args.device as string | undefined));
    case "get_search_performance":
      return ok("Search performance.", getSearch(asPeriod(args.period) ?? "last_28_days"));
    case "check_page_speed":
      return pagespeed(String(args.page ?? "/"), args.strategy === "desktop" ? "desktop" : "mobile");

    case "draft_task": {
      if (!args.title) return err("A task needs a title. Ask the user what the task is.");
      if (!TEAM.includes(String(args.owner))) return err(`Owner must be one of: ${TEAM.join(", ")}. Ask who should own it.`);
      const dup = workspace.state.tasks.find((t) => similar(t.title, String(args.title)));
      if (dup) {
        return {
          status: "duplicate",
          retryable: false,
          message: `A similar task already exists (${dup.id}: "${dup.title}", owner ${dup.owner}). Ask the user whether this is the same task or a separate one.`,
        };
      }
      // A redraft of an open draft is a correction: replace the old draft instead of calling it a duplicate.
      const superseded = workspace.state.drafts.filter(
        (d) => d.type === "create_task" && d.state === "awaiting_confirmation" && similar(String(d.payload.title), String(args.title)),
      );
      superseded.forEach((d) => workspace.setDraftState(d.id, "cancelled"));
      const summary = `Task for ${args.owner} (${args.priority} priority): ${args.title}${args.due ? `, due ${args.due}` : ""}`;
      const note = superseded.length ? `This replaces earlier draft ${superseded.map((d) => d.id).join(", ")}.` : "";
      return draftResult(workspace.addDraft({ type: "create_task", payload: args, summary, needsApproval: false }), note);
    }

    case "draft_monitor": {
      if (!METRICS.includes(String(args.metric))) return err(`Unknown metric. Use one of: ${METRICS.join(", ")}.`);
      if (!Number.isFinite(Number(args.threshold))) return err("Threshold must be a number. Ask the user for it.");
      if (!NOTIFY.includes(String(args.notify))) return err(`Notify channel must be one of ${NOTIFY.join(", ")}.`);
      const summary = `Alert on ${args.notify} when ${String(args.metric).replace(/_/g, " ")} goes ${args.condition} ${args.threshold}`;
      return draftResult(workspace.addDraft({ type: "create_monitor", payload: args, summary, needsApproval: false }));
    }

    case "draft_business_action": {
      const problem = validateBusinessAction(args);
      if (problem) return err(problem);
      const policy = policyFor(args);
      if (policy.verdict === "refuse") {
        return { status: "rejected", retryable: false, message: `${policy.reason} Tell the user this cannot be done and suggest a compliant alternative.` };
      }
      const summary = describeAction(args);
      const d = workspace.addDraft({
        type: "business_action",
        payload: args,
        summary,
        needsApproval: policy.verdict === "approval",
        approvalReason: policy.reason,
      });
      return draftResult(
        d,
        policy.verdict === "approval" ? `After the user confirms, this will go to the ${APPROVER} for approval because: ${policy.reason}` : "",
      );
    }

    case "confirm_action": {
      const d = workspace.getDraft(String(args.draft_id ?? ""));
      if (!d) return err(`No draft with id ${args.draft_id}.`, false);
      if (d.state !== "awaiting_confirmation") return err(`Draft ${d.id} is already ${d.state.replace(/_/g, " ")}.`, false);
      if (ctx.lastUserInputAt <= d.createdAt) {
        return {
          status: "error",
          retryable: false,
          message: `Blocked: the user has not answered since draft ${d.id} was created. Read it back and wait for their yes before calling confirm_action.`,
        };
      }
      if (d.needsApproval) {
        workspace.setDraftState(d.id, "awaiting_approval");
        return {
          status: "needs_approval",
          retryable: false,
          message: `Sent to the ${APPROVER} for approval (${d.approvalReason}). Tell the user it is pending and that you will confirm by voice once they decide. Do not call confirm_action again for ${d.id}.`,
          data: { draft_id: d.id },
        };
      }
      workspace.execute(d);
      return ok(`Done: ${d.summary}. Confirm the outcome to the user in one sentence. Reference id ${d.id}.`, { id: d.id });
    }

    case "cancel_action": {
      const d = workspace.getDraft(String(args.draft_id ?? ""));
      if (!d) return err(`No draft with id ${args.draft_id}.`, false);
      if (d.state !== "awaiting_confirmation" && d.state !== "awaiting_approval")
        return err(`Draft ${d.id} is already ${d.state.replace(/_/g, " ")}; it cannot be cancelled. Use undo_last_action to revert an executed action.`, false);
      workspace.setDraftState(d.id, "cancelled");
      return { status: "cancelled", retryable: false, message: `Draft ${d.id} discarded.` };
    }

    case "undo_last_action": {
      const rec = workspace.undoLast();
      return rec ? ok(`Reverted: ${rec.summary}.`) : err("Nothing to undo in this session.", false);
    }

    case "flag_unclear_input":
      return ok(`Logged. Now ask the user to repeat or clarify, quoting what you heard ("${args.heard}").`);

    default:
      return err(`Unknown tool ${name}.`, false);
  }
}

// One-line description of each call for the action log.
export function summariseCall(name: string, args: Record<string, unknown>, r: ToolResult): string {
  const d = (r.data ?? {}) as Record<string, unknown>;
  switch (name) {
    case "get_traffic_overview":
      return `Pulled traffic overview (${args.period ?? "last_7_days"})`;
    case "get_conversion_funnel":
      return `Pulled checkout funnel (${args.device ?? "all devices"})`;
    case "get_search_performance":
      return "Pulled Search Console queries";
    case "check_page_speed":
      return r.status === "ok" ? `PageSpeed ${args.page} (${args.strategy ?? "mobile"}): score ${d.performance_score}` : `PageSpeed ${args.page} failed`;
    case "flag_unclear_input":
      return `Unclear input (${args.reason}): heard "${args.heard}"`;
    default:
      return r.message.split(". ")[0];
  }
}
