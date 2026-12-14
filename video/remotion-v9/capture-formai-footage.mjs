// Repeatable LocalForm AI footage capture with fictional inputs only.
// Usage: node capture-formai-footage.mjs [--out out] [--base http://127.0.0.1:8123]
// Requires: repo-root `npm run build` first (loads ../../dist unpacked).
// Records the vault-add + autofill flow on the greenhouse fixture using the
// fictional Fiona Example identity; nothing real ever enters the frame.
import { spawn } from "node:child_process";
import { mkdir, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 || i + 1 >= args.length ? fallback : args[i + 1];
};
const out = path.resolve(flag("--out", "out"));
const base = flag("--base", "http://127.0.0.1:8123");
await mkdir(out, { recursive: true });

try {
  await access(path.join(root, "dist", "manifest.json"));
} catch {
  console.error("missing ../../dist: run `npm run build` from the repo root first");
  process.exit(2);
}

const server = spawn("python3", ["-m", "http.server", "8123"], { cwd: root, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));
const extDir = path.join(root, "dist");
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  recordVideo: { dir: out, size: { width: 1280, height: 800 } },
  args: [`--load-extension=${extDir}`, `--disable-extensions-except=${extDir}`, "--no-sandbox"]
});

try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 20000 });
  const id = new URL(worker.url()).host;
  console.log("extension:", id);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/sidepanel.html`);
  await panel.click('button[data-tab="tab-vault"]');
  await panel.evaluate(() => { document.querySelector("#add-fact-card").open = true; });
  // Fictional identity only: values match the mv3-form fixture fields.
  for (const [key, value] of [["Full Name", "Fiona Example"], ["Email", "fiona@example.test"], ["Phone", "555-0100"], ["Project summary", "Built a fictional calendar export."], ["Preferred location", "Berkeley"], ["Preferred shift", "Evening"]]) {
    await panel.fill("#new-fact-key", key);
    await panel.fill("#new-fact-value", value);
    await panel.click("#btn-add-fact");
  }
  console.log("vault facts added");

  const form = await context.newPage();
  await form.goto(`${base}/tests/fixtures/mv3-form.html`);
  await form.waitForLoadState("networkidle");
  // Keep the form frontmost: the panel fills the ACTIVE tab, and acting on
  // the panel object does not steal focus the way bringToFront would.
  await form.bringToFront();
  await panel.click('button[data-tab="tab-fill"]');
  await panel.click("#btn-autofill-now");
  await panel.waitForTimeout(8000);
  const status = await panel.textContent("#autofill-status-box").catch(() => "");
  console.log("autofill status:", (status || "").trim().slice(0, 120));
  await panel.screenshot({ path: path.join(out, "capture-panel.png") });
  await form.screenshot({ path: path.join(out, "capture-form.png") });
  console.log("saved to", out);
} finally {
  await context.close();
  server.kill();
}
