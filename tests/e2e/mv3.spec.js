import { cp, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { chromium, expect, test } from "@playwright/test";

const dist = fileURLToPath(new URL("../../dist", import.meta.url));
const form = new URL("../fixtures/mv3-form.html", import.meta.url);

async function verifyAutofill(extensionPath, captureDir) {
  const html = await readFile(form);
  const server = createServer((_, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  let context;
  try {
    context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      ...(captureDir && {
        slowMo: 220,
        recordVideo: {
          dir: captureDir,
          size: { width: 1280, height: 782 },
        },
      }),
      args: [
        "--disable-extensions-except=" + extensionPath,
        "--load-extension=" + extensionPath,
        "--disable-blink-features=AIPromptAPI",
      ],
    });
    const failed = [];
    const external = [];
    const errors = [];
    context.on("requestfailed", request => failed.push(request.url() + " " + request.failure()?.errorText));
    context.on("request", request => {
      const url = new URL(request.url());
      if (["http:", "https:"].includes(url.protocol) && url.origin !== origin) external.push(url.origin);
    });
    context.on("weberror", error => errors.push(error.error().message));
    context.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    expect(new URL(worker.url()).protocol).toBe("chrome-extension:");
    const panel = await context.newPage();
    panel.setDefaultTimeout(5_000);
    await panel.goto(new URL("sidepanel.html", worker.url()).href);
    expect(await worker.evaluate(() => chrome.sidePanel.getPanelBehavior())).toEqual({ openPanelOnActionClick: true });
    expect(await panel.evaluate(() => typeof LanguageModel)).toBe("undefined");
    await expect(panel.locator("#ai-status-text")).toHaveText("AI Unavailable");
    await panel.getByRole("button", { name: "AI Model" }).click();
    await expect(panel.locator("#model-headline")).toHaveText("On-device AI is not available in this Chrome");
    await expect(panel.locator("#btn-open-on-device-internals")).toBeVisible();
    expect(await panel.evaluate(async () => (await chrome.storage.local.get("cloudOptIn")).cloudOptIn === true)).toBe(false);

    await panel.getByRole("button", { name: "Vault" }).click();
    await expect(panel.locator("#vault-count-badge")).toHaveText("0 facts");
    await panel.locator("#add-fact-card > summary").click();
    const facts = [
      ["Email", "fixture@example.test", "contact"],
      ["Project summary", "Built a local calendar export.", "professional"],
      ["Preferred location", "Berkeley", "location"],
      ["Preferred shift", "Evening", "preferences"],
      ["Include workshop materials", "Yes", "preferences"],
    ];
    for (const [index, [key, value, category]] of facts.entries()) {
      await panel.locator("#new-fact-key").fill(key);
      await panel.locator("#new-fact-value").fill(value);
      await panel.locator("#new-fact-category").selectOption(category);
      await panel.getByRole("button", { name: "Save Fact to Vault" }).click();
      await expect(panel.locator("#add-fact-status")).toHaveText("Fact saved.");
      await expect(panel.locator("#vault-count-badge")).toHaveText(index === 0 ? "1 fact" : (index + 1) + " facts");
    }
    await panel.reload();
    await panel.getByRole("button", { name: "Vault" }).click();
    await expect(panel.locator("#vault-count-badge")).toHaveText("5 facts");
    await expect(panel.locator(".vault-value-input").first()).not.toBeEmpty();

    await panel.getByRole("button", { name: "Auto-Fill", exact: true }).click();
    const target = await context.newPage();
    await target.goto(origin);
    await target.bringToFront();
    await panel.locator("#btn-autofill-now").click();
    await expect(panel.locator("#autofill-status-box")).toHaveText(/Filled 5 of 6 fields.*Essay drafting failed:.*LanguageModel.*unavailable/s);
    await expect(target.getByRole("textbox", { name: "Email" })).toHaveValue("fixture@example.test");
    await expect(target.getByRole("textbox", { name: "Project summary" })).toHaveValue("Built a local calendar export.");
    await expect(target.getByRole("combobox", { name: "Preferred location" })).toHaveValue("berkeley");
    await expect(target.getByRole("radio", { name: "Evening" })).toBeChecked();
    await expect(target.getByRole("checkbox", { name: "Include workshop materials" })).toBeChecked();
    await expect(target.getByRole("textbox", { name: "Why this role?" })).toHaveValue("");

    await panel.locator('[data-tab="tab-observer"]').click();
    await panel.getByText("Paste text, upload a file or import from Google Drive", { exact: true }).click();
    await panel.locator("#source-pasted-text").fill("I built a local calendar export.");
    await panel.getByRole("button", { name: "Learn from all" }).click();
    await expect(panel.locator("#source-progress")).toContainText(/Learn from all failed:.*LanguageModel.*unavailable/);
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
    expect(external).toEqual([]);
    if (captureDir) {
      await context.close();
      context = undefined;
      await rename(await panel.video().path(), join(captureDir, "vault-and-autofill.webm"));
      await rename(await target.video().path(), join(captureDir, "fictional-form.webm"));
    }
  } finally {
    await context?.close();
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test("unpacked MV3 fills from a persisted vault and reports unavailable AI without cloud traffic",
  ({}, testInfo) => {
    const capture = process.env.LOCALFORM_RECORD_DEMO === "1";
    if (capture) testInfo.setTimeout(90_000);
    return verifyAutofill(dist, capture ? testInfo.outputPath("demo") : undefined);
  });
test("unpacked MV3 injects the matcher before autofill when the tab has no content script", async ({}, testInfo) => {
  const extensionPath = testInfo.outputPath("extension");
  await cp(dist, extensionPath, { recursive: true });
  const manifestPath = join(extensionPath, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  // Reproduce an already-open tab with no receiver, without replacing the browser's scripting API.
  delete manifest.content_scripts;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await verifyAutofill(extensionPath);
});

test("packaged panel states copy, consent order, and safe failures without reading source", async () => {
  // Replaces the source-string guards (hybrid copy, setup copy, consent
  // order, error-surface wiring): every assertion below reads rendered UI
  // or live runtime state, so a helper rename or README rewrite cannot
  // break it, while a visible regression does.
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [
      "--disable-extensions-except=" + dist,
      "--load-extension=" + dist,
      "--disable-blink-features=AIPromptAPI",
    ],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const panel = await context.newPage();
    panel.setDefaultTimeout(5_000);
    await panel.goto(new URL("sidepanel.html", worker.url()).href);
    // No exclusive on-device claim anywhere visible, open tabs included.
    await expect(panel.getByText("Runs 100% on-device")).toHaveCount(0);
    await panel.getByRole("button", { name: "AI Model" }).click();
    // Default-off cloud copy present on the AI Model tab, inside its details.
    await expect(panel.locator("#model-headline")).not.toHaveText("Checking on-device AI...");
    await panel.locator("#model-details > summary").click();
    await expect(panel.getByText("Cloud is off by default").first()).toBeVisible();
    // Hybrid indicator hidden when no Firebase config is present.
    await expect(panel.locator("#hybrid-mode-line")).toBeHidden();
    // Setup path points at on-device internals, never at flags.
    await expect(panel.locator("#btn-open-on-device-internals")).toBeVisible();
    await expect(panel.getByText("chrome://flags")).toHaveCount(0);
    // Shared consent box sits outside (before) every tab pane, so it shows
    // from whichever tab started the run.
    const order = await panel.evaluate(() => {
      const consent = document.getElementById("improve-cloud-consent");
      const firstPane = document.querySelector(".tab-pane");
      if (!consent || !firstPane) return "missing";
      return consent.compareDocumentPosition(firstPane) & Node.DOCUMENT_POSITION_FOLLOWING
        ? "consent-first"
        : "pane-first";
    });
    expect(order).toBe("consent-first");
    // Cloud stays off unless the user opts in.
    expect(await panel.evaluate(async () => (await chrome.storage.local.get("cloudOptIn")).cloudOptIn === true)).toBe(false);
    // The Auto-Fill failure surface exists and starts empty; the shared
    // failure path's safe wording is asserted by the vault/autofill failure
    // texts elsewhere in this suite (no raw secrets in visible copy).
    await panel.getByRole("button", { name: "Auto-Fill", exact: true }).click();
    await expect(panel.locator("#btn-autofill-now")).toBeVisible();
    await expect(panel.locator("#autofill-status-box")).not.toContainText(/failed:/i);
  } finally {
    await context.close();
  }
});

test("packaged autofill agrees with the offline field-decision fixture", async () => {
  const { vault, expected } = JSON.parse(await readFile(new URL("../fixtures/field-decisions.json", import.meta.url), "utf8"));
  const url = "http://127.0.0.1/field-decisions.html";
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [
      "--disable-extensions-except=" + dist,
      "--load-extension=" + dist,
      "--disable-blink-features=AIPromptAPI",
    ],
  });
  try {
    await context.route("**/*", (route) => new URL(route.request().url()).protocol === "chrome-extension:"
      ? route.continue()
      : route.request().url() === url
        ? route.fulfill({ contentType: "text/html", path: fileURLToPath(new URL("../fixtures/field-decisions.html", import.meta.url)) })
        : route.abort());
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    await expect.poll(() => worker.evaluate(async () =>
      Array.isArray((await chrome.storage.local.get("userContextVault")).userContextVault)
    )).toBe(true);
    await worker.evaluate((userContextVault) => chrome.storage.local.set({ userContextVault }), vault);
    const panel = await context.newPage();
    await panel.goto(new URL("sidepanel.html", worker.url()).href);
    await panel.getByRole("button", { name: "Auto-Fill", exact: true }).click();
    const target = await context.newPage();
    await target.goto(url);
    await target.bringToFront();
    await panel.locator("#btn-autofill-now").click();
    // #49: 4 genuine writes (project, materials, first-name, start-date); the
    // pre-filled attendance "No" is abstained and no longer re-stamped/counted.
    await expect(panel.locator("#autofill-status-box")).toHaveText(/Automatic fill: 4 of 12 fields.*Essay drafting failed:.*LanguageModel.*unavailable/s);

    for (const [id, decision] of Object.entries(expected)) {
      const control = target.locator("#" + id);
      const review = panel.locator(`.review-row[data-field$="_${id}"]`);
      const value = decision.action === "fill" ? decision.value : decision.preserved;
      if (await control.getAttribute("type") === "checkbox") {
        await expect(control, id).toBeChecked({ checked: value === true });
      } else {
        await expect(control, id).toHaveValue(value ?? "");
      }
      await expect(review, id).toHaveCount(decision.action === "review" ? 1 : 0);
      if (decision.action === "review") await expect(review.locator(".review-edit"), id).toHaveValue(decision.value);
    }

    // A draft stored by an older version must never be reused (#20): the
    // essay field takes the normal draft route, which fails loudly here
    // because the Prompt API is disabled, and no review row offers it.
    const staleDraft = "Example draft for review.";
    await worker.evaluate((value) => chrome.storage.local.set({
      activeSessionContext: { preDraftedCoverLetter: value }
    }), staleDraft);
    await target.reload();
    await target.bringToFront();
    await panel.locator("#btn-autofill-now").click();
    await expect(panel.locator("#autofill-status-box")).toContainText("Essay drafting failed:");
    await expect(panel.locator('.review-row[data-field$="_role"]')).toHaveCount(0);
    await expect(panel.locator(".review-edit")).not.toHaveValue(staleDraft);
    await expect(target.locator("#role")).toHaveValue("");
  } finally {
    await context.close();
  }
});

test("driveSync persists merged promptGuidance inside the worker queue without clobbering concurrent edits or losing state on panel close / upload failure (#22)", async () => {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [
      "--disable-extensions-except=" + dist,
      "--load-extension=" + dist,
      "--disable-blink-features=AIPromptAPI",
    ],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const panel = await context.newPage();
    panel.setDefaultTimeout(5_000);
    await panel.goto(new URL("sidepanel.html", worker.url()).href);

    // Stub Drive transport inside the worker so real chrome.storage.local,
    // enqueueMutation, driveSync, and sidepanel message handling execute end-to-end.
    await worker.evaluate(() => {
      const origGetManifest = chrome.runtime.getManifest.bind(chrome.runtime);
      chrome.runtime.getManifest = () => ({
        ...origGetManifest(),
        oauth2: { client_id: "test-client-123456.apps.googleusercontent.com", scopes: [] }
      });
      chrome.identity.getAuthToken = async () => ({ token: "test-drive-token" });
      chrome.identity.removeCachedAuthToken = async () => {};

      globalThis.__driveTest = {
        remotePayload: {
          schemaVersion: 1,
          userContextVault: [{ id: "remote-1", key: "City", value: "San Francisco", category: "Contact", updatedAt: 2000 }],
          learnedMappings: [],
          learnedAliases: [],
          fillOutcomes: [],
          syncTombstones: [],
          promptGuidance: [{ id: "global", text: "Remote synced guidance", updatedAt: 2000 }]
        },
        failPush: false,
        releasePush: null,
        pushStarted: null,
        resetPushGate() {
          this.pushStarted = new Promise((resolve) => { this._markPushStarted = resolve; });
          this._pushGate = new Promise((resolve) => { this.releasePush = resolve; });
        }
      };
      globalThis.__driveTest.resetPushGate();

      const origFetch = globalThis.fetch.bind(globalThis);
      globalThis.fetch = async (url, init = {}) => {
        const href = String(url);
        if (!href.includes("googleapis.com")) return origFetch(url, init);
        const method = (init.method || "GET").toUpperCase();
        if (method === "GET" && href.includes("spaces=appDataFolder")) {
          return new Response(JSON.stringify({ files: [{ id: "file-1" }] }), { status: 200, headers: { "content-type": "application/json" } });
        }
        if (method === "GET" && href.includes("/files/file-1?alt=media")) {
          return new Response(JSON.stringify(globalThis.__driveTest.remotePayload), { status: 200, headers: { "content-type": "application/json" } });
        }
        if (method === "PATCH" || method === "POST") {
          globalThis.__driveTest._markPushStarted();
          await globalThis.__driveTest._pushGate;
          if (globalThis.__driveTest.failPush) {
            return new Response("upstream upload failure", { status: 500 });
          }
          return new Response(JSON.stringify({ id: "file-1" }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response("unexpected", { status: 404 });
      };
    });

    // Scenario 1: Throttled upload + user edits guidance after local merge before sync reply.
    const syncPromise = panel.evaluate(() => chrome.runtime.sendMessage({ type: "drive:sync" }));
    await worker.evaluate(() => globalThis.__driveTest.pushStarted);

    // Merged guidance is already committed locally before push completes.
    const midSync = await worker.evaluate(() => chrome.storage.local.get(["promptGuidance", "userContextVault"]));
    expect(midSync.promptGuidance.global).toBe("Remote synced guidance");
    expect(midSync.userContextVault.map((e) => e.id)).toContain("remote-1");

    // User edits guidance in the panel while upload is still in flight.
    await panel.evaluate(() =>
      chrome.runtime.sendMessage({ type: "guidance:save", op: "edit", target: "global", text: "Newer local edit during upload", source: "user" })
    );
    await worker.evaluate(() => globalThis.__driveTest.releasePush());
    const syncRes = await syncPromise;
    expect(syncRes.ok).toBe(true);
    expect(syncRes.promptGuidance).toBeUndefined();

    // Newer local edit survives after drive:sync completes.
    const afterSync = await worker.evaluate(() => chrome.storage.local.get(["promptGuidance", "driveSyncedAt"]));
    expect(afterSync.promptGuidance.global).toBe("Newer local edit during upload");
    expect(typeof afterSync.driveSyncedAt).toBe("number");

    // Scenario 2 & 3: Panel closes during upload AND upload fails after local merge.
    await worker.evaluate(async () => {
      await chrome.storage.local.clear();
      globalThis.__driveTest.remotePayload = {
        schemaVersion: 1,
        userContextVault: [{ id: "remote-2", key: "Role", value: "Engineer", category: "Work", updatedAt: 4000 }],
        learnedMappings: [],
        learnedAliases: [],
        fillOutcomes: [],
        syncTombstones: [],
        promptGuidance: [{ id: "global", text: "Remote guidance survives failed push", updatedAt: 4000 }]
      };
      globalThis.__driveTest.failPush = true;
      globalThis.__driveTest.resetPushGate();
    });

    await panel.evaluate(() => {
      chrome.runtime.sendMessage({ type: "drive:sync" }).catch(() => {});
    });
    await worker.evaluate(() => globalThis.__driveTest.pushStarted);
    await panel.close();
    await worker.evaluate(() => globalThis.__driveTest.releasePush());
    await expect.poll(async () => {
      const s = await worker.evaluate(() => chrome.storage.local.get(["promptGuidance", "userContextVault", "driveSyncedAt"]));
      return {
        guidance: s.promptGuidance?.global,
        vaultIds: (s.userContextVault || []).map((e) => e.id),
        syncedAt: s.driveSyncedAt ?? null
      };
    }).toEqual({
      guidance: "Remote guidance survives failed push",
      vaultIds: ["remote-2"],
      syncedAt: null
    });
  } finally {
    await context.close();
  }
});

test("Ask Stop cancels streaming transport, closes reader, suppresses discarded output, and keeps normal streaming working (#21)", async () => {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [
      "--disable-extensions-except=" + dist,
      "--load-extension=" + dist,
      "--disable-blink-features=AIPromptAPI",
    ],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const panel = await context.newPage();
    panel.setDefaultTimeout(5_000);
    await panel.goto(new URL("sidepanel.html", worker.url()).href);

    // Part 1: Local-only (#19) with the Prompt API disabled: HybridPromptSession
    // refuses before the SDK is reached, with the cloud-removed notice as the
    // error, no cloud traffic attempted.
    const hybridResult = await panel.evaluate(async () => {
      const { HybridPromptSession } = await import(chrome.runtime.getURL("lib/hybrid-session.js"));
      const errors = [];
      let sdkReached = false;
      const fakeModel = {
        generateContentStream() {
          sdkReached = true;
          return Promise.resolve({ stream: (async function* () {})(), response: Promise.resolve({}) });
        }
      };
      const session = new HybridPromptSession(
        { getGenerativeModel: () => fakeModel, InferenceMode: { PREFER_ON_DEVICE: "prefer_on_device", ONLY_ON_DEVICE: "only_on_device" } },
        {},
        { allowCloud: true }
      );
      session.onError = (e) => errors.push(e);
      let message = null;
      try {
        for await (const _ of session.promptStreaming("long question")) { /* drain */ }
      } catch (err) {
        message = err?.message || String(err);
      }
      return {
        refused: /cloud leg was removed/.test(message || ""),
        sdkReached,
        lastError: session.lastError ?? null,
        errorsCount: errors.length
      };
    });

    expect(hybridResult).toEqual({
      refused: true,
      sdkReached: false,
      lastError: expect.stringMatching(/cloud leg was removed/),
      errorsCount: 1
    });

    // Part 2: End-to-end Ask UI Stop button with a streaming LanguageModel that ignores signal.
    await panel.evaluate(() => {
      globalThis.__askStream = {
        mode: "slow",
        readerClosed: false,
        signalAborted: false,
        releaseSecond: null
      };
      globalThis.LanguageModel = {
        async availability() { return "available"; },
        async create() {
          return {
            promptStreaming(_prompt, opts) {
              const sig = opts?.signal;
              sig?.addEventListener("abort", () => { globalThis.__askStream.signalAborted = true; });
              let idx = 0;
              return {
                [Symbol.asyncIterator]() {
                  return {
                    async next() {
                      idx += 1;
                      if (idx === 1) return { value: "First chunk", done: false };
                      if (globalThis.__askStream.mode === "slow") {
                        await new Promise((resolve) => { globalThis.__askStream.releaseSecond = resolve; });
                      }
                      if (idx === 2) return { value: "Second chunk", done: false };
                      return { value: undefined, done: true };
                    },
                    async return() {
                      globalThis.__askStream.readerClosed = true;
                      return { value: undefined, done: true };
                    }
                  };
                }
              };
            },
            destroy() {}
          };
        }
      };
      document.getElementById("prompt-tools").style.display = "";
      document.getElementById("ask-src-page").checked = false;
      document.getElementById("ask-src-vault").checked = true;
    });

    await panel.locator('button[data-tab="tab-ai"]').click();
    await panel.locator("#ask-question").fill("Summarize my profile");
    await panel.locator("#btn-ask").click();
    await expect(panel.locator("#ask-answer")).toHaveText("First chunk");
    await panel.locator("#btn-ask-stop").click();
    await expect(panel.locator("#ask-answer")).toHaveText("Stopped.");
    await expect(panel.locator("#btn-ask-save")).toBeHidden();

    // Even if the underlying transport tries to emit chunk 2 later, nothing updates the UI.
    const abortState = await panel.evaluate(async () => {
      globalThis.__askStream.releaseSecond?.();
      await new Promise((r) => setTimeout(r, 50));
      return {
        signalAborted: globalThis.__askStream.signalAborted,
        readerClosed: globalThis.__askStream.readerClosed,
        answerText: document.getElementById("ask-answer").textContent
      };
    });
    expect(abortState).toEqual({
      signalAborted: true,
      readerClosed: true,
      answerText: "Stopped."
    });

    // Repeat without Stop: full answer streams and Save button appears.
    await panel.evaluate(() => { globalThis.__askStream.mode = "fast"; });
    await panel.locator("#btn-ask").click();
    await expect(panel.locator("#ask-answer")).toHaveText("First chunkSecond chunk");
    await expect(panel.locator("#btn-ask-save")).toBeVisible();
  } finally {
    await context.close();
  }
});
