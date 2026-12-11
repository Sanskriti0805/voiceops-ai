// Exercises the agent's tool layer end to end without a Live session.
import { runTool } from "../src/lib/tools";
import { workspace } from "../src/lib/workspace";

const show = (label: string, r: { status: string; message: string }) => console.log(`${label.padEnd(28)} ${r.status.padEnd(20)} ${r.message.slice(0, 110)}`);

(async () => {
  show("traffic", await runTool("get_traffic_overview", {}));
  show("funnel mobile", await runTool("get_conversion_funnel", { device: "mobile" }));
  show("pagespeed /checkout", await runTool("check_page_speed", { page: "/checkout" }));
  show("pagespeed unknown", await runTool("check_page_speed", { page: "/blog" }));

  const t = await runTool("draft_task", { title: "Compress checkout images", owner: "Dev team", priority: "high", due: "Friday" });
  show("draft task", t);
  const tid = (t.data as { draft_id: string }).draft_id;
  show("cancel (correction)", await runTool("cancel_action", { draft_id: tid }));
  const t2 = await runTool("draft_task", { title: "Compress checkout images", owner: "Dev team", priority: "high", due: "Monday" });
  show("redraft task", t2);
  show("confirm task", await runTool("confirm_action", { draft_id: (t2.data as { draft_id: string }).draft_id }));
  show("confirm again", await runTool("confirm_action", { draft_id: (t2.data as { draft_id: string }).draft_id }));
  show("duplicate task", await runTool("draft_task", { title: "compress the checkout page images", owner: "Dev team", priority: "high" }));
  show("bad owner", await runTool("draft_task", { title: "x", owner: "Rahul", priority: "low" }));

  const fs = await runTool("draft_business_action", { action: "set_free_shipping_threshold", value: "500" });
  show("draft free shipping", fs);
  show("confirm -> approval", await runTool("confirm_action", { draft_id: (fs.data as { draft_id: string }).draft_id }));
  show("discount 50%", await runTool("draft_business_action", { action: "apply_sitewide_discount", value: "50" }));
  show("discount 15% draft", await runTool("draft_business_action", { action: "apply_sitewide_discount", value: "15" }));
  show("budget unknown campaign", await runTool("draft_business_action", { action: "change_ad_budget", target: "Insta", value: "15000" }));
  show("budget 'pandrah'", await runTool("draft_business_action", { action: "change_ad_budget", target: "Google Search - Brand", value: "pandrah" }));
  const small = await runTool("draft_business_action", { action: "change_ad_budget", target: "Google Search - Brand", value: "3500" });
  show("small budget change", small);
  show("confirm small budget", await runTool("confirm_action", { draft_id: (small.data as { draft_id: string }).draft_id }));
  show("long title", await runTool("draft_business_action", { action: "update_meta_title", target: "/products/kumkumadi-oil", value: "x".repeat(70) }));
  show("bad monitor metric", await runTool("draft_monitor", { metric: "bounce", condition: "below", threshold: 1, notify: "WhatsApp" }));

  console.log("budgets before undo:", JSON.stringify(workspace.state.settings.adBudgetsInr));
  show("undo", await runTool("undo_last_action", {}));
  console.log("budgets after undo: ", JSON.stringify(workspace.state.settings.adBudgetsInr));
  show("undo", await runTool("undo_last_action", {}));
  console.log("tasks after 2 undos:", workspace.state.tasks.length);
  show("undo empty", await runTool("undo_last_action", {}));
  console.log("awaiting approval:", workspace.state.drafts.filter((d) => d.state === "awaiting_approval").map((d) => d.id));
})();
