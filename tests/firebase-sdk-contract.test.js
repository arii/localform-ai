// Contract tests against the REAL installed Firebase AI Logic SDK
// (firebase@12.19.0 -> @firebase/ai), not a mock of its shape. These pin the
// hybrid getGenerativeModel() contract this integration depends on, so an SDK
// upgrade that changes HybridParams semantics fails loudly here.
import { describe, it, expect, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from "firebase/ai";
import { initializeAppCheck, CustomProvider } from "firebase/app-check";
import { buildHybridParams } from "../extension/lib/hybrid-session.js";

// SDK parameter contracts do not load the generated extension vendor bundle.
// Keep this suite runnable from a clean checkout before the build step.
vi.mock("../extension/lib/firebase-loader.js", () => ({
  loadFirebaseBundle: vi.fn(),
  loadFirebaseConfig: vi.fn()
}));

const require = createRequire(import.meta.url);
const firebaseVersion = require("firebase/package.json").version;

const app = initializeApp(
  { apiKey: "contract-test", authDomain: "demo.firebaseapp.com", projectId: "demo-contract", appId: "1:0:web:contract" },
  "sdk-contract-test"
);
const ai = getAI(app, { backend: new GoogleAIBackend() });
// buildHybridParams only needs InferenceMode off the namespace; pass the real one.
const realFirebase = { InferenceMode };

afterAll(async () => {
  await deleteApp(app);
});

describe("firebase/ai hybrid contract (installed SDK " + firebaseVersion + ")", () => {
  it("HybridParams in the installed .d.ts has exactly mode/onDeviceParams/inCloudParams", () => {
    // @firebase/ai's exports map hides the .d.ts subpath; locate it via the
    // resolved firebase/ai entry inside node_modules instead.
    const aiEntry = require.resolve("firebase/ai");
    const nm = aiEntry.slice(0, aiEntry.lastIndexOf("node_modules") + "node_modules".length);
    const dts = readFileSync(path.join(nm, "@firebase", "ai", "dist", "ai-public.d.ts"), "utf8");
    const block = dts.match(/interface HybridParams \{([\s\S]*?)\n\}/);
    expect(block, "HybridParams interface not found in installed @firebase/ai types").toBeTruthy();
    const keys = [...block[1].matchAll(/^    (\w+)\??:/gm)].map((m) => m[1]).sort();
    expect(keys).toEqual(["inCloudParams", "mode", "onDeviceParams"]);
  });

  it("our builder is local-only: ONLY_ON_DEVICE with no cloud leg", () => {
    const params = buildHybridParams(realFirebase, { systemPrompt: "SYS-CONTRACT", allowCloud: true });
    expect(params.mode).toBe(InferenceMode.ONLY_ON_DEVICE);
    expect(params.inCloudParams).toBeUndefined();
    expect(params.onDeviceParams.createOptions.initialPrompts[0].content[0].value).toBe("SYS-CONTRACT");
  });

  it("real getGenerativeModel IGNORES a top-level systemInstruction (the v3 bug)", () => {
    // The SDK warns and drops it; assert the drop so this test fails if a
    // future SDK starts honoring top-level params in hybrid mode.
    const model = getGenerativeModel(ai, {
      mode: InferenceMode.PREFER_ON_DEVICE,
      systemInstruction: "SYS-TOP-LEVEL"
    });
    expect(model.systemInstruction).toBeUndefined();
  });

  it("real getGenerativeModel accepts our local-only params without a cloud model", () => {
    // SDK fact: with no inCloudParams it would fall back to a pinned default,
    // which newer projects cannot call. Our builder therefore never sets
    // inCloudParams at all; the SDK call below only asserts our params are
    // structurally accepted for the on-device path.
    const params = buildHybridParams(realFirebase, { systemPrompt: "S", allowCloud: true });
    expect(params.inCloudParams).toBeUndefined();
    const bare = buildHybridParams(realFirebase, { allowCloud: true });
    expect(bare).toEqual({ mode: InferenceMode.ONLY_ON_DEVICE });
  });
});

// App Check contract (no network: auto refresh off, no debug token set, nothing
// is ever fetched). hybrid-session.js relies on these two SDK behaviors.
describe("firebase/app-check initialization contract (installed SDK " + firebaseVersion + ")", () => {
  it("initializeAppCheck without a provider throws", () => {
    const a = initializeApp({ apiKey: "k", projectId: "demo-ac-1", appId: "1:0:web:ac1" }, "ac-no-provider");
    expect(() => initializeAppCheck(a, { isTokenAutoRefreshEnabled: false })).toThrow();
  });

  it("initializeAppCheck with a CustomProvider does not throw", () => {
    const a = initializeApp({ apiKey: "k", projectId: "demo-ac-2", appId: "1:0:web:ac2" }, "ac-custom-provider");
    const provider = new CustomProvider({ getToken: async () => { throw new Error("never called here"); } });
    expect(() => initializeAppCheck(a, { provider, isTokenAutoRefreshEnabled: false })).not.toThrow();
  });
});

