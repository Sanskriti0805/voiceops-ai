// The "business system" the agent writes to: tasks, monitors, store settings,
// drafts awaiting confirmation, approvals awaiting a human, and an audit log.
// It lives in the browser (localStorage) so the demo needs no database; the
// interface is small enough to back with Firestore later.

export type LogStatus =
  | "ok"
  | "pending_confirmation"
  | "needs_approval"
  | "approved"
  | "rejected"
  | "error"
  | "duplicate"
  | "cancelled"
  | "undone"
  | "clarify"
  | "info";

export interface LogEntry {
  id: string;
  ts: number;
  tool?: string;
  args?: Record<string, unknown>;
  status: LogStatus;
  summary: string;
  ms?: number;
  actor: "agent" | "human" | "system";
}

export type DraftType = "create_task" | "create_monitor" | "business_action";
export type DraftState = "awaiting_confirmation" | "awaiting_approval" | "executed" | "cancelled" | "rejected" | "undone";

export interface Draft {
  id: string;
  type: DraftType;
  payload: Record<string, unknown>;
  summary: string;
  state: DraftState;
  approvalReason?: string;
  createdAt: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  owner: string;
  priority: "high" | "medium" | "low";
  due?: string;
  createdAt: number;
}

export interface Monitor {
  id: string;
  metric: string;
  condition: "below" | "above";
  threshold: number;
  notify: string;
  createdAt: number;
}

export interface Settings {
  sitewideDiscountPct: number;
  freeShippingThresholdInr: number | null;
  shippingFeeInr: number;
  adBudgetsInr: Record<string, number>;
  metaTitles: Record<string, string>;
}

interface UndoRecord {
  draftId: string;
  summary: string;
  revert: () => void;
}

export interface WorkspaceState {
  tasks: Task[];
  monitors: Monitor[];
  settings: Settings;
  drafts: Draft[];
  log: LogEntry[];
  latencies: number[];
}

const KEY = "voiceops-workspace-v1";

export const TEAM = ["Founder", "Ops Manager", "Dev team", "Marketing"];
export const APPROVER = "Ops Manager";

function initialState(): WorkspaceState {
  return {
    tasks: [],
    monitors: [],
    settings: {
      sitewideDiscountPct: 0,
      freeShippingThresholdInr: null,
      shippingFeeInr: 99,
      adBudgetsInr: { "Instagram - Diwali Glow": 8000, "Google Search - Brand": 3000 },
      metaTitles: { "/products/kumkumadi-oil": "Product 14 | Shop" },
    },
    drafts: [],
    log: [],
    latencies: [],
  };
}

let counter = 0;
// Short numeric ids (TSK-101, ACT-102) so the agent can read them aloud.
export const uid = (p: string) => (p === "log" ? `log-${Date.now()}-${++counter}` : `${p}-${100 + ++counter}`);

class Workspace {
  state: WorkspaceState = initialState();
  private undoStack: UndoRecord[] = [];
  private listeners = new Set<() => void>();

  load() {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.state = { ...initialState(), ...JSON.parse(raw) };
      const nums = this.state.drafts.map((d) => Number(d.id.split("-")[1]) - 100).filter(Number.isFinite);
      counter = Math.max(counter, ...nums, 0);
    } catch {
      /* corrupt storage: start fresh */
    }
    this.emit();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.state;

  private emit() {
    this.state = { ...this.state };
    if (typeof window !== "undefined") localStorage.setItem(KEY, JSON.stringify(this.state));
    this.listeners.forEach((l) => l());
  }

  reset() {
    this.state = initialState();
    this.undoStack = [];
    this.emit();
  }

  log(e: Omit<LogEntry, "id" | "ts">) {
    this.state.log = [{ ...e, id: uid("log"), ts: Date.now() }, ...this.state.log].slice(0, 200);
    this.emit();
  }

  addLatency(ms: number) {
    this.state.latencies = [...this.state.latencies, ms].slice(-50);
    this.emit();
  }

  addDraft(d: Omit<Draft, "id" | "createdAt" | "state">): Draft {
    const draft: Draft = { ...d, id: uid(d.type === "business_action" ? "ACT" : d.type === "create_task" ? "TSK" : "MON"), createdAt: Date.now(), state: "awaiting_confirmation" };
    this.state.drafts = [draft, ...this.state.drafts];
    this.emit();
    return draft;
  }

  getDraft(id: string) {
    const norm = id.trim().toUpperCase();
    return this.state.drafts.find((d) => d.id.toUpperCase() === norm) ?? null;
  }

  setDraftState(id: string, state: DraftState, approvalReason?: string) {
    this.state.drafts = this.state.drafts.map((d) => (d.id === id ? { ...d, state, approvalReason: approvalReason ?? d.approvalReason } : d));
    this.emit();
  }

  // Applies a confirmed draft to the business system and records how to revert it.
  execute(draft: Draft): string {
    const p = draft.payload;
    let revert: () => void = () => {};
    if (draft.type === "create_task") {
      const t: Task = {
        id: draft.id,
        title: String(p.title),
        description: String(p.description ?? ""),
        owner: String(p.owner),
        priority: (p.priority as Task["priority"]) ?? "medium",
        due: p.due ? String(p.due) : undefined,
        createdAt: Date.now(),
      };
      this.state.tasks = [t, ...this.state.tasks];
      revert = () => (this.state.tasks = this.state.tasks.filter((x) => x.id !== t.id));
    } else if (draft.type === "create_monitor") {
      const m: Monitor = {
        id: draft.id,
        metric: String(p.metric),
        condition: p.condition as Monitor["condition"],
        threshold: Number(p.threshold),
        notify: String(p.notify),
        createdAt: Date.now(),
      };
      this.state.monitors = [m, ...this.state.monitors];
      revert = () => (this.state.monitors = this.state.monitors.filter((x) => x.id !== m.id));
    } else {
      const before = structuredClone(this.state.settings);
      const s = this.state.settings;
      switch (p.action) {
        case "apply_sitewide_discount":
          s.sitewideDiscountPct = Number(p.value);
          break;
        case "set_free_shipping_threshold":
          s.freeShippingThresholdInr = Number(p.value);
          break;
        case "change_ad_budget":
          s.adBudgetsInr = { ...s.adBudgetsInr, [String(p.target)]: Number(p.value) };
          break;
        case "update_meta_title":
          s.metaTitles = { ...s.metaTitles, [String(p.target)]: String(p.value) };
          break;
      }
      this.state.settings = { ...s };
      revert = () => (this.state.settings = before);
    }
    this.undoStack.push({ draftId: draft.id, summary: draft.summary, revert });
    this.setDraftState(draft.id, "executed");
    return draft.id;
  }

  undoLast(): UndoRecord | null {
    const rec = this.undoStack.pop();
    if (!rec) return null;
    rec.revert();
    this.setDraftState(rec.draftId, "undone");
    return rec;
  }
}

export const workspace = new Workspace();
