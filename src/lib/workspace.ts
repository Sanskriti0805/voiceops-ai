// The "business system" the agent writes to: tasks, monitors, store settings,
// drafts awaiting confirmation, approvals awaiting a human, and an audit log.
// It lives in the browser (localStorage) so the demo needs no database; the
// interface is small enough to back with Firestore later.

export type LogStatus =
  "running" | "ok" | "pending_confirmation" | "needs_approval" | "approved" | "rejected" | "error" | "duplicate" | "cancelled" | "undone" | "clarify" | "info";

export interface LogEntry {
  id: string;
  ts: number;
  tool?: string;
  args?: Record<string, unknown>;
  status: LogStatus;
  summary: string;
  ms?: number;
  actor: "agent" | "human" | "system";
  data?: unknown; // what a read tool returned, for the evidence panel
}

export type DraftType = "create_task" | "create_monitor" | "business_action";
export type DraftState = "awaiting_confirmation" | "awaiting_approval" | "executed" | "cancelled" | "rejected" | "undone";

export interface Draft {
  id: string;
  type: DraftType;
  payload: Record<string, unknown>;
  summary: string;
  state: DraftState;
  needsApproval: boolean; // decided once, when drafted, so the user is told the truth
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

// Plain data, so undo still works after a page reload.
interface UndoRecord {
  draftId: string;
  summary: string;
  type: DraftType;
  settingsBefore?: Settings;
}

export interface WorkspaceState {
  tasks: Task[];
  monitors: Monitor[];
  settings: Settings;
  drafts: Draft[];
  log: LogEntry[];
  latencies: number[];
  undo: UndoRecord[];
}

const KEY = "voiceops-workspace-v2";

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
    undo: [],
  };
}

let counter = 0;
// Short numeric ids (TSK-101, ACT-102) so the agent can read them aloud.
export const uid = (p: string) => (p === "log" ? `log-${Date.now()}-${++counter}` : `${p}-${100 + ++counter}`);

class Workspace {
  state: WorkspaceState = initialState();
  private listeners = new Set<() => void>();

  load() {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.state = { ...initialState(), ...JSON.parse(raw) };
      // A reload ends any in-flight tool call.
      this.state.log = this.state.log.map((l) => (l.status === "running" ? { ...l, status: "cancelled" as const } : l));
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
    this.emit();
  }

  log(e: Omit<LogEntry, "id" | "ts">): string {
    const id = uid("log");
    this.state.log = [{ ...e, id, ts: Date.now() }, ...this.state.log].slice(0, 200);
    this.emit();
    return id;
  }

  updateLog(id: string, patch: Partial<LogEntry>) {
    this.state.log = this.state.log.map((l) => (l.id === id ? { ...l, ...patch } : l));
    this.emit();
  }

  addLatency(ms: number) {
    this.state.latencies = [...this.state.latencies, ms].slice(-50);
    this.emit();
  }

  addDraft(d: Omit<Draft, "id" | "createdAt" | "state">): Draft {
    const prefix = d.type === "business_action" ? "ACT" : d.type === "create_task" ? "TSK" : "MON";
    const draft: Draft = { ...d, id: uid(prefix), createdAt: Date.now(), state: "awaiting_confirmation" };
    this.state.drafts = [draft, ...this.state.drafts];
    this.emit();
    return draft;
  }

  getDraft(id: string) {
    const norm = id.trim().toUpperCase();
    return this.state.drafts.find((d) => d.id.toUpperCase() === norm) ?? null;
  }

  setDraftState(id: string, state: DraftState) {
    this.state.drafts = this.state.drafts.map((d) => (d.id === id ? { ...d, state } : d));
    this.emit();
  }

  // Applies a confirmed draft to the business system and records how to revert it.
  execute(draft: Draft): string {
    const p = draft.payload;
    const rec: UndoRecord = { draftId: draft.id, summary: draft.summary, type: draft.type };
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
    } else {
      rec.settingsBefore = structuredClone(this.state.settings);
      const s = structuredClone(this.state.settings);
      switch (p.action) {
        case "apply_sitewide_discount":
          s.sitewideDiscountPct = Number(p.value);
          break;
        case "set_free_shipping_threshold":
          s.freeShippingThresholdInr = Number(p.value);
          break;
        case "change_ad_budget":
          s.adBudgetsInr[String(p.target)] = Number(p.value);
          break;
        case "update_meta_title":
          s.metaTitles[String(p.target)] = String(p.value);
          break;
      }
      this.state.settings = s;
    }
    this.state.undo = [...this.state.undo, rec].slice(-30);
    this.setDraftState(draft.id, "executed");
    return draft.id;
  }

  peekUndo(): UndoRecord | null {
    return this.state.undo[this.state.undo.length - 1] ?? null;
  }

  undoLast(): UndoRecord | null {
    const rec = this.peekUndo();
    if (!rec) return null;
    this.state.undo = this.state.undo.slice(0, -1);
    if (rec.type === "create_task") this.state.tasks = this.state.tasks.filter((t) => t.id !== rec.draftId);
    else if (rec.type === "create_monitor") this.state.monitors = this.state.monitors.filter((m) => m.id !== rec.draftId);
    else if (rec.settingsBefore) this.state.settings = rec.settingsBefore;
    this.setDraftState(rec.draftId, "undone");
    return rec;
  }
}

export const workspace = new Workspace();
