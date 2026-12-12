import { chromium, expect, test } from "@playwright/test";
import { createHarnessServer } from "../../harness/server.mjs";

test("web-first sidepanel harness runs vault -> observe -> autofill -> edit/submit -> confirm mapping -> refill without an extension", async () => {
  const server = createHarnessServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = "http://127.0.0.1:" + server.address().port;

  let browser;
  try {
    browser = await chromium.launch({
      channel: "chromium",
      args: ["--disable-blink-features=AIPromptAPI"]
    });
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(5_000);

    const failed = [];
    const external = [];
    const errors = [];
    page.on("requestfailed", (req) => failed.push(req.url() + " " + req.failure()?.errorText));
    page.on("request", (req) => {
      const u = new URL(req.url());
      if (["http:", "https:"].includes(u.protocol) && u.origin !== origin) external.push(u.origin);
    });
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(origin);

    const fixture = page.frameLocator("#fixture-frame");
    const panel = page.frameLocator("#sidepanel-frame");

    // Verify fixture form and sidepanel loaded without any extension installed.
    await expect(fixture.locator("#application-form")).toBeVisible();
    await expect(panel.locator("#ai-status-text")).toHaveText("AI Unavailable");

    // 1. Enable observer for 127.0.0.1.
    await panel.locator('[data-tab="tab-observer"]').click();
    const observeBtn = panel.locator("#btn-observe-toggle");
    await expect(observeBtn).toHaveText("Start observing 127.0.0.1");
    await observeBtn.click();
    await expect(observeBtn).toHaveText("Stop observing 127.0.0.1");

    // 2. Add 3 vault facts and verify persistence across reload (localStorage-backed).
    await panel.locator('[data-tab="tab-vault"]').click();
    await expect(panel.locator("#vault-count-badge")).toHaveText("0 facts");
    await panel.locator("#add-fact-card > summary").click();
    const facts = [
      ["Email Address", "ada@personal.example", "contact"],
      ["Work Email", "ada@work.example", "contact"],
      ["Phone Number", "555-0100", "contact"]
    ];
    for (const [index, [key, value, category]] of facts.entries()) {
      await panel.locator("#new-fact-key").fill(key);
      await panel.locator("#new-fact-value").fill(value);
      await panel.locator("#new-fact-category").selectOption(category);
      await panel.getByRole("button", { name: "Save Fact to Vault" }).click();
      await expect(panel.locator("#add-fact-status")).toHaveText("Fact saved.");
      await expect(panel.locator("#vault-count-badge")).toHaveText(index === 0 ? "1 fact" : `${index + 1} facts`);
    }

    await page.reload();
    await expect(fixture.locator("#application-form")).toBeVisible();
    await panel.locator('[data-tab="tab-vault"]').click();
    await expect(panel.locator("#vault-count-badge")).toHaveText("3 facts");

    // 3. Auto-Fill the greenhouse fixture form.
    await panel.locator('[data-tab="tab-fill"]').click();
    await panel.locator("#btn-autofill-now").click();
    await expect(panel.locator("#autofill-status-box")).toContainText(/Filled 2 of 10 fields/);
    await expect(fixture.locator("#email")).toHaveValue("ada@personal.example");
    await expect(fixture.locator("#phone")).toHaveValue("555-0100");

    // 4. Edit one filled field to another vault entry's value and submit.
    await fixture.locator("#email").fill("ada@work.example");
    await fixture.locator("#harness-submit-btn").click();
    await expect(fixture.locator("#harness-submit-status")).toHaveText("Submitted");

    // 5. Fill tab records kept/edited/cleared outcome.
    await expect(panel.locator("#fill-stats-line")).toHaveText(
      "Last fill: 1 kept, 1 edited, 0 cleared. Kept-rate over last 1 fills: 50%"
    );

    // 6. Observer -> Learned section shows quarantined mapping; press Confirm.
    await panel.locator('[data-tab="tab-observer"]').click();
    const learned = panel.locator("#learned-container");
    await expect(learned).toContainText("email address");
    await expect(learned).toContainText("Work Email");
    await expect(learned).toContainText("learned, unconfirmed");
    await learned.getByRole("button", { name: "Confirm" }).click();
    await expect(learned).toContainText("learned from your edit");
    await expect(learned.getByRole("button", { name: "Confirm" })).toHaveCount(0);

    // 7. Reload fixture form and refill: corrected value is used and kept-rate rises.
    await page.locator("#btn-harness-reload-form").click();
    await expect(fixture.locator("#email")).toHaveValue("");
    await expect(fixture.locator("#phone")).toHaveValue("");

    await panel.locator('[data-tab="tab-fill"]').click();
    await panel.locator("#btn-autofill-now").click();
    await expect(fixture.locator("#email")).toHaveValue("ada@work.example");
    await expect(fixture.locator("#phone")).toHaveValue("555-0100");

    await fixture.locator("#harness-submit-btn").click();
    await expect(panel.locator("#fill-stats-line")).toHaveText(
      "Last fill: 2 kept, 0 edited, 0 cleared. Kept-rate over last 2 fills: 75%"
    );

    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
