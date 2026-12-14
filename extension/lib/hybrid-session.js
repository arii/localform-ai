// ============================================================================
// LocalForm AI - Firebase AI Logic hybrid session (#BuildHybridAI)
// ============================================================================
// Routes prompt requests through the Firebase AI Logic Web SDK. By default the
// mode is ONLY_ON_DEVICE: Gemini Nano via Chrome's Prompt API, never the cloud.
// Only when the user turns on the cloud option does the mode become
// PREFER_ON_DEVICE: on-device first, then the cloud-hosted Gemini Developer API
// model. This is the same hybrid inference path the
// #BuildHybridAI rules ask for, and it satisfies "imported and actually
// called": every panel prompt goes through getGenerativeModel() here whenever
// a local Firebase config exists.
//
// The returned session mirrors the subset of Chrome's LanguageModel session
// interface the panel uses ({ prompt, promptStreaming, destroy }), so callers
// need no changes. Returns null when Firebase is not configured or the SDK
// bundle is missing; callers then keep using the built-in APIs directly.
//
// SDK contract notes (firebase@12.19.0, verified against the bundled
// @firebase/ai types and runtime):
// - With a hybrid `mode`, getGenerativeModel() IGNORES every top-level
//   param except mode/onDeviceParams/inCloudParams (it warns and drops them),
//   so the system prompt must be set per leg: inCloudParams.systemInstruction
//   for cloud, onDeviceParams.createOptions.initialPrompts for on-device.
// - inCloudParams requires an explicit model name; gemini-2.5-flash-lite is
//   the SDK's own default when inCloudParams is omitted.
// - Per-request generationConfig.responseSchema only reaches the CLOUD leg.
//   On-device structured output comes exclusively from
//   onDeviceParams.promptOptions.responseConstraint, fixed when the model is
//   created - so this module keeps one model per distinct responseConstraint.
//
// Setup: see firebase-config.example.js. Config and App Check debug tokens
// are local-only and gitignored; never commit them.

import { loadFirebaseBundle, loadFirebaseConfig } from "./firebase-loader.js";

const REQUIRED_CONFIG_KEYS = ["apiKey", "projectId", "appId"];
const PLACEHOLDER_VALUE = /^\s*(YOUR[_-]|TODO|REPLACE|XXX)/i;

// In-cloud model for the hybrid cloud leg. The SDK's own fallback default
// (gemini-2.5-flash-lite) is rejected for newer Firebase projects ("no longer
// available to new users", verified live 2026-11-24), so this module ALWAYS
// sets inCloudParams explicitly; gemini-3.5-flash-lite is the replacement the
// API itself names in that error.
const DEFAULT_HYBRID_IN_CLOUD_MODEL = "gemini-3.5-flash-lite";

// Hard cap on every cloud response, thinking tokens included (Gemini API:
// max_output_tokens "acts as a hard cutoff", https://ai.google.dev/gemini-api/docs/thinking).
// It bounds the cost of one cloud request: at the published $2.50 per 1M output
// tokens, 4096 tokens is about one cent.
export const CLOUD_MAX_OUTPUT_TOKENS = 4096;

// The Firebase Schema shape is a subset of OpenAPI 3.0: uppercase type names,
// and only these fields. Chrome's responseConstraint accepts full JSON
// Schema, so extra keys (maxLength, additionalProperties, ...) are dropped.
const FIREBASE_SCHEMA_KEYS = ["type", "description", "nullable", "enum", "properties", "required", "items", "format"];

export function toFirebaseSchema(node) {
  if (!node || typeof node !== "object") return undefined;
  const out = {};
  for (const key of FIREBASE_SCHEMA_KEYS) {
    if (!(key in node)) continue;
    if (key === "type" && typeof node.type === "string") {
      out.type = node.type.toUpperCase();
    } else if (key === "properties" && node.properties && typeof node.properties === "object") {
      out.properties = {};
      for (const [name, child] of Object.entries(node.properties)) {
        out.properties[name] = toFirebaseSchema(child);
      }
    } else if (key === "items") {
      out.items = toFirebaseSchema(node.items);
    } else {
      out[key] = node[key];
    }
  }
  return out;
}

export function configLooksUsable(config) {
  if (!config || typeof config !== "object") return false;
  return REQUIRED_CONFIG_KEYS.every(
    (key) => typeof config[key] === "string" && config[key].trim() !== "" && !PLACEHOLDER_VALUE.test(config[key])
  );
}

// Builds getGenerativeModel() params that SDK 12.19 actually honors: nothing
// but mode/onDeviceParams/inCloudParams at the top level. The system prompt
// is applied to BOTH legs; a responseConstraint is applied to the on-device
// leg as raw JSON Schema (the Prompt API's own format, forwarded unchanged).
//
// allowCloud is the user's explicit cloud opt-in and must be passed as a
// boolean. Without it the mode is ONLY_ON_DEVICE and no cloud leg is built, so
// nothing can reach the cloud: if the on-device model is unavailable the
// prompt fails loudly instead of falling back. With it, the mode is
// PREFER_ON_DEVICE (on-device first, cloud when needed).
export function buildHybridParams(firebase, { systemPrompt, responseConstraint, allowCloud } = {}) {
  if (typeof allowCloud !== "boolean") throw new Error("buildHybridParams: allowCloud must be true or false");
  const params = { mode: allowCloud ? firebase.InferenceMode.PREFER_ON_DEVICE : firebase.InferenceMode.ONLY_ON_DEVICE };
  const onDeviceParams = {};
  if (systemPrompt) {
    onDeviceParams.createOptions = {
      initialPrompts: [{ role: "system", content: [{ type: "text", value: systemPrompt }] }]
    };
  }
  if (responseConstraint) {
    onDeviceParams.promptOptions = { responseConstraint };
  }
  if (Object.keys(onDeviceParams).length > 0) params.onDeviceParams = onDeviceParams;
  if (!allowCloud) return params;
  // With cloud allowed, always set inCloudParams: it requires a model name, and
  // the SDK's stale built-in default must never apply (see DEFAULT_HYBRID_IN_CLOUD_MODEL).
  params.inCloudParams = {
    model: DEFAULT_HYBRID_IN_CLOUD_MODEL,
    generationConfig: { maxOutputTokens: CLOUD_MAX_OUTPUT_TOKENS }
  };
  if (systemPrompt) params.inCloudParams.systemInstruction = systemPrompt;
  return params;
}

// Warms the on-device model without blocking session creation: the SDK
// documents that PREFER_ON_DEVICE falls back to cloud inference while the
// on-device model is still downloading (and a first-time Nano download is
// many GB), so awaiting here would stall every prompt flow. The promise is
// always catch-handled so a failed or unsupported download can never surface
// as an unhandled rejection.
function warmDeviceModel(model) {
  const ready = model.initializeDeviceModel?.(() => {});
  if (ready && typeof ready.catch === "function") {
    ready.catch((err) => console.warn("LocalForm AI: on-device model warm-up failed:", err));
  }
}

let firebaseAppPromise = null;
let appCheckActive = false;

async function getOrInitFirebaseApp(firebase, config, appCheckDebugToken) {
  if (!firebaseAppPromise) {
    firebaseAppPromise = (async () => {
      const app = firebase.initializeApp(config);
      // Firebase can enforce App Check for AI Logic projects. initializeAppCheck
      // needs a provider object; calling it without one throws. This build
      // supports the Firebase web debug-token flow only: with a debug token set
      // (set before initializeAppCheck, never committed), the SDK sends that
      // token and never calls the provider. The provider below exists to satisfy
      // the SDK and refuses to attest on its own: an extension cannot load the
      // reCAPTCHA scripts a real provider needs. Without a debug token App
      // Check stays off. Initialization is not proof the cloud accepts the
      // token; that depends on the project and is checked by a real cloud call.
      appCheckActive = false;
      if (appCheckDebugToken) {
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheckDebugToken;
        try {
          const provider = new firebase.CustomProvider({
            getToken: async () => {
              throw new Error("App Check needs the debug token in this build; no attestation provider is available.");
            }
          });
          firebase.initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });
          appCheckActive = true;
        } catch (err) {
          // On-device inference does not call the cloud API and works without
          // App Check; only the cloud fallback leg needs the token.
          console.warn("LocalForm AI: App Check init failed; cloud fallback may be rejected:", err);
        }
      }
      return app;
    })();
  }
  return firebaseAppPromise;
}

export function getHybridStatus() {
  return { appCheckActive };
}

export function describeCloudFailure(err) {
  const msg = (err?.message || String(err)).toLowerCase();
  const code = (err?.code || "").toLowerCase();
  const codeRejection = /app-?check|permission-denied/.test(code);
  const msgRejection = /\bapp ?check\b|permission[_ -]?denied|\[403\]|\b403\b\s*(forbidden)?|status:?\s*403\b/i.test(msg);
  if (codeRejection || msgRejection) {
    return "The cloud request was rejected (App Check or access). Nothing was answered by the cloud; on-device inference only works if Chrome's built-in model is available.";
  }
  const short = (err?.message || String(err)).slice(0, 140);
  return `The cloud request failed: ${short}`;
}

const CLOUD_OFF_MESSAGE =
  "On-device AI is unavailable and the cloud option is off, so nothing was sent. Turn on \"Allow cloud AI\" in the AI Model tab to use the cloud.";

export class HybridPromptSession {
  constructor(firebase, ai, { systemPrompt, allowCloud } = {}) {
    this.firebase = firebase;
    this.allowCloud = allowCloud;
    this.ai = ai;
    this.systemPrompt = systemPrompt;
    // One GenerativeModel per distinct responseConstraint, because the
    // on-device constraint is fixed in onDeviceParams at model creation.
    this.models = new Map();
    this.destroyed = false;
    // Telemetry.updateTokenUsage() reads contextUsage/contextWindow when set.
    this.contextWindow = 9216; // on-device Prompt API token limit
    this.isHybrid = true;
    // "on_device" or "in_cloud" when the SDK reports which leg answered; null otherwise.
    this.lastBackend = null;
  }

  // The SDK sends the request to the cloud whenever Chrome has no Prompt API at
  // all, whatever the mode says (it builds no on-device adapter then). With
  // cloud off, refuse before the SDK is reached unless the Prompt API exists.
  assertNoCloudLeak() {
    if (this.allowCloud) return;
    if (!globalThis.LanguageModel) throw new Error(CLOUD_OFF_MESSAGE);
  }

  getModel(responseConstraint) {
    const key = responseConstraint ? JSON.stringify(responseConstraint) : "";
    let model = this.models.get(key);
    if (!model) {
      model = this.firebase.getGenerativeModel(
        this.ai,
        buildHybridParams(this.firebase, { systemPrompt: this.systemPrompt, responseConstraint, allowCloud: this.allowCloud })
      );
      this.models.set(key, model);
      // Every panel flow that creates a session starts from a click, so the
      // SDK's "call on/after a user interaction" requirement holds here.
      warmDeviceModel(model);
    }
    return model;
  }

  buildRequest(text, responseConstraint) {
    if (!responseConstraint) return text;
    return {
      contents: [{ role: "user", parts: [{ text }] }],
      // A request-level generationConfig replaces the model-level one, so the
      // output cap is repeated here.
      generationConfig: {
        maxOutputTokens: CLOUD_MAX_OUTPUT_TOKENS,
        responseMimeType: "application/json",
        responseSchema: toFirebaseSchema(responseConstraint)
      }
    };
  }

  createAbortError(signal) {
    const reason = signal?.reason;
    if (reason instanceof Error && reason.name === "AbortError") return reason;
    const err = new Error(typeof reason === "string" ? reason : "The operation was aborted.");
    err.name = "AbortError";
    return err;
  }

  isAbortError(err, signal) {
    return err?.name === "AbortError" || Boolean(signal?.aborted);
  }

  async prompt(text, { responseConstraint, signal } = {}) {
    if (signal?.aborted) throw this.createAbortError(signal);
    try {
      this.assertNoCloudLeak();
      // signal cancels the HTTP request; it cannot undo work the backend already started.
      const result = await this.getModel(responseConstraint).generateContent(this.buildRequest(text, responseConstraint), ...(signal ? [{ signal }] : []));
      if (signal?.aborted) throw this.createAbortError(signal);
      const response = result.response;
      const total = response?.usageMetadata?.totalTokenCount;
      if (typeof total === "number") this.contextUsage = total;
      this.lastBackend = response?.inferenceSource ?? null;
      return response.text();
    } catch (err) {
      if (!this.isAbortError(err, signal)) {
        this.lastError = this.allowCloud ? describeCloudFailure(err) : CLOUD_OFF_MESSAGE;
        this.onError?.(this.lastError);
        throw err;
      }
      throw err?.name === "AbortError" ? err : this.createAbortError(signal);
    }
  }

  // The panel's stream reader tolerates both cumulative and delta chunks;
  // Firebase yields delta chunks. Forward signal where supported, and close
  // the stream reader immediately on abort so no further chunks are emitted.
  async *promptStreaming(text, { responseConstraint, signal } = {}) {
    if (signal?.aborted) throw this.createAbortError(signal);
    let result;
    let iterator;
    let closed = false;
    const closeIterator = () => {
      if (closed) return;
      closed = true;
      try {
        Promise.resolve(iterator?.return?.()).catch(() => {});
      } catch {
        // Ignore reader-close errors during cancellation.
      }
    };
    const onAbort = () => closeIterator();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      this.assertNoCloudLeak();
      // signal cancels the HTTP request where supported; it cannot undo work the backend already started.
      result = await this.getModel(responseConstraint).generateContentStream(
        this.buildRequest(text, responseConstraint),
        ...(signal ? [{ signal }] : [])
      );
      if (signal?.aborted) {
        result?.response?.catch?.(() => {});
        throw this.createAbortError(signal);
      }
      iterator = result.stream[Symbol.asyncIterator]();
      while (true) {
        if (signal?.aborted) throw this.createAbortError(signal);
        const step = await (signal
          ? new Promise((resolve, reject) => {
              const abortWait = () => reject(this.createAbortError(signal));
              if (signal.aborted) return abortWait();
              signal.addEventListener("abort", abortWait, { once: true });
              iterator.next().then(
                (val) => {
                  signal.removeEventListener("abort", abortWait);
                  resolve(val);
                },
                (err) => {
                  signal.removeEventListener("abort", abortWait);
                  reject(err);
                }
              );
            })
          : iterator.next());
        if (signal?.aborted) throw this.createAbortError(signal);
        if (step.done) break;
        yield step.value.text();
      }
      if (signal?.aborted) throw this.createAbortError(signal);
      const final = await result.response;
      if (signal?.aborted) throw this.createAbortError(signal);
      const total = final?.usageMetadata?.totalTokenCount;
      if (typeof total === "number") this.contextUsage = total;
      this.lastBackend = final?.inferenceSource ?? null;
    } catch (err) {
      if (this.isAbortError(err, signal)) {
        result?.response?.catch?.(() => {});
        throw err?.name === "AbortError" ? err : this.createAbortError(signal);
      }
      this.lastError = this.allowCloud ? describeCloudFailure(err) : CLOUD_OFF_MESSAGE;
      this.onError?.(this.lastError);
      throw err;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) closeIterator();
    }
  }

  destroy() {
    this.destroyed = true;
  }
}

// Returns a hybrid session, or null when Firebase is not configured locally.
// options mirrors the LanguageModel.create() options used by the panel;
// only systemPrompt is mapped (per leg, see buildHybridParams).
export async function isHybridConfigured() {
  const configModule = await loadFirebaseConfig();
  return configLooksUsable(configModule?.firebaseConfig);
}

export async function createHybridPromptSession(options = {}) {
  if (typeof options.allowCloud !== "boolean") throw new Error("createHybridPromptSession: allowCloud must be true or false");
  const configModule = await loadFirebaseConfig();
  if (!configLooksUsable(configModule?.firebaseConfig)) return null;

  let firebase;
  try {
    firebase = await loadFirebaseBundle();
  } catch (err) {
    console.warn("LocalForm AI: Firebase bundle not found; run `npm run build`.", err);
    return null;
  }

  const app = await getOrInitFirebaseApp(firebase, configModule.firebaseConfig, configModule.appCheckDebugToken);
  const ai = firebase.getAI(app, { backend: new firebase.GoogleAIBackend() });
  const session = new HybridPromptSession(firebase, ai, { systemPrompt: options.systemPrompt, allowCloud: options.allowCloud });
  // Create and warm the default (unconstrained) model immediately, so SDK
  // setup actually runs at session creation rather than on first prompt.
  session.getModel();
  return session;
}

// Test-only: reset the cached Firebase app between cases.
export function __resetHybridSessionForTests() {
  appCheckActive = false;
  firebaseAppPromise = null;
}

