// Exercises the agent's tool layer end to end without a Live session.
// Run: npm run test:tools
import { runTool, type ToolResult } from "../src/lib/tools";
import { workspace } from "../src/lib/workspace";

let failures = 0;
const said = () => ({ lastUserInputAt: Date.now() + 1 }); // the user answered after the draft
const silent = { lastUserInputAt: 0 }; // nobody has spoken since the draft

function check(label: string, r: ToolResult, expected: ToolResult["status"]) {
  const pass = r.status === expected;
  if (!pass) failures++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${label.padEnd(34)} ${r.status.padEnd(20)} ${r.message.slice(0, 90)}`);
}
const id = (r: ToolResult) => (r.data as { draft_id: string }).draft_id;

(async () => {
  check("traffic", await runTool("get_traffic_overview", {}), "ok");
  check("funnel mobile", await runTool("get_conversion_funnel", { device: "mobile" }), "ok");
  check("pagespeed /checkout", await runTool("check_page_speed", { page: "/checkout" }), "ok");
  check("pagespeed unknown page", await runTool("check_page_speed", { page: "/blog" }), "error");

  // Correction mid-sentence: redraft before cancel must replace, not report a duplicate.
  const t1 = await runTool("draft_task", { title: "Compress checkout images", owner: "Dev team", priority: "high", due: "Friday" });
  check("draft task (Friday)", t1, "pending_confirmation");
  const t2 = await runTool("draft_task", { title: "Compress checkout images", owner: "Dev team", priority: "high", due: "Monday" });
  check("redraft (Monday) supersedes", t2, "pending_confirmation");
  check("old draft is cancelled", await runTool("confirm_action", { draft_id: id(t1) }, said()), "error");

  // Read-back guard: no confirm without a reply after the draft.
  check("confirm with no reply -> blocked", await runTool("confirm_action", { draft_id: id(t2) }, silent), "error");
  check("confirm after yes", await runTool("confirm_action", { draft_id: id(t2) }, said()), "ok");
  check("confirm twice", await runTool("confirm_action", { draft_id: id(t2) }, said()), "error");
  check("cancel executed -> refused", await runTool("cancel_action", { draft_id: id(t2) }), "error");
  check("duplicate of saved task", await runTool("draft_task", { title: "compress the checkout page images", owner: "Dev team", priority: "high" }), "duplicate");
  check("one shared word is not a dup", await runTool("draft_task", { title: "Fix checkout copy", owner: "Marketing", priority: "low" }), "pending_confirmation");
  check("bad owner", await runTool("draft_task", { title: "x", owner: "Rahul", priority: "low" }), "error");

  const h1 = await runTool("draft_task", { title: "चेकआउट पेज की इमेज छोटी करो", owner: "Dev team", priority: "high" });
  await runTool("confirm_action", { draft_id: id(h1) }, said());
  check("Hindi duplicate detected", await runTool("draft_task", { title: "चेकआउट पेज की इमेज कंप्रेस करो", owner: "Dev team", priority: "high" }), "duplicate");

  // Approval routing is decided at draft time and shown to the user.
  const fs = await runTool("draft_business_action", { action: "set_free_shipping_threshold", value: "500" });
  check("draft free shipping", fs, "pending_confirmation");
  check("confirm -> approval queue", await runTool("confirm_action", { draft_id: id(fs) }, said()), "needs_approval");
  check("discount 50% refused", await runTool("draft_business_action", { action: "apply_sitewide_discount", value: "50" }), "rejected");
  check("unknown campaign", await runTool("draft_business_action", { action: "change_ad_budget", target: "Insta", value: "15000" }), "error");
  check("amount 'pandrah'", await runTool("draft_business_action", { action: "change_ad_budget", target: "Google Search - Brand", value: "pandrah" }), "error");
  const small = await runTool("draft_business_action", { action: "change_ad_budget", target: "Google Search - Brand", value: "3500" });
  check("small budget change", small, "pending_confirmation");
  check("confirm small budget", await runTool("confirm_action", { draft_id: id(small) }, said()), "ok");
  check("title over 60 chars", await runTool("draft_business_action", { action: "update_meta_title", target: "/products/kumkumadi-oil", value: "x".repeat(70) }), "error");
  check("unknown monitor metric", await runTool("draft_monitor", { metric: "bounce", condition: "below", threshold: 1, notify: "WhatsApp" }), "error");

  // Undo is plain data, so it survives a reload.
  const before = JSON.stringify(workspace.state.settings.adBudgetsInr);
  const persisted = JSON.parse(JSON.stringify(workspace.state));
  workspace.state = persisted; // simulate reload
  check("undo after reload", await runTool("undo_last_action", {}), "ok");
  const after = JSON.stringify(workspace.state.settings.adBudgetsInr);
  console.log(`      budgets ${before} -> ${after}`);
  if (!after.includes('"Google Search - Brand":3000')) failures++;
  check("undo Hindi task", await runTool("undo_last_action", {}), "ok");
  check("undo checkout task", await runTool("undo_last_action", {}), "ok");
  check("nothing left to undo", await runTool("undo_last_action", {}), "error");

  console.log(failures ? `\n${failures} FAILED` : "\nall passed");
  process.exit(failures ? 1 : 0);
})();
