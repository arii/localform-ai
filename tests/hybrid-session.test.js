import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createHybridPromptSession,
  buildHybridParams,
  configLooksUsable,
  toFirebaseSchema,
  __resetHybridSessionForTests
} from "../extension/lib/hybrid-session.js";
import { loadFirebaseBundle, loadFirebaseConfig } from "../extension/lib/firebase-loader.js";
import { SUGGESTION_SCHEMA } from "../extension/lib/prompt-guidance.js";
import { PROFILE_FACTS_SCHEMA } from "../extension/lib/profile-ingest.js";

vi.mock("../extension/lib/firebase-loader.js", () => ({
  loadFirebaseBundle: vi.fn(),
  loadFirebaseConfig: vi.fn()
}));

const VALID_CONFIG = {
  apiKey: "test-key",
  authDomain: "demo.firebaseapp.com",
  projectId: "demo-project",
  appId: "1:123:web:abc"
};

function fakeFirebase() {
  const generateContent = vi.fn(async () => ({
    response: {
      text: () => '{"ok":true}',
      usageMetadata: { totalTokenCount: 42 }
    }
  }));
  const chunks = [{ text: () => "he" }, { text: () => "llo" }];
  const generateContentStream = vi.fn(async () => ({
    stream: (async function* () { for (const c of chunks) yield c; })(),
    response: Promise.resolve({ usageMetadata: { totalTokenCount: 7 } })
  }));
  const models = [];
  const makeModel = () => {
    const m = { generateContent, generateContentStream, initializeDeviceModel: vi.fn(() => Promise.resolve()) };
    models.push(m);
    return m;
  };
  const model = makeModel();
  const getGenerativeModel = vi.fn(() => model);
  const firebase = {
    initializeApp: vi.fn(() => ({ name: "[DEFAULT]" })),
    initializeAppCheck: vi.fn(),
    CustomProvider: class { constructor(o) { this.o = o; } },
    getAI: vi.fn(() => ({})),
    GoogleAIBackend: class {},
    InferenceMode: { PREFER_ON_DEVICE: "PREFER_ON_DEVICE", ONLY_ON_DEVICE: "ONLY_ON_DEVICE" },
    getGenerativeModel,
    __model: model
  };
  return firebase;
}

describe("configLooksUsable", () => {
  it("rejects missing, empty, or placeholder configs", () => {
    expect(configLooksUsable(null)).toBe(false);
    expect(configLooksUsable({})).toBe(false);
    expect(configLooksUsable({ apiKey: "", projectId: "p", appId: "a" })).toBe(false);
    expect(configLooksUsable({ apiKey: "YOUR_KEY", projectId: "p", appId: "a" })).toBe(false);
  });
  it("accepts a filled config", () => {
    expect(configLooksUsable(VALID_CONFIG)).toBe(true);
  });
});

describe("toFirebaseSchema", () => {
  it("maps JSON Schema to the Firebase subset with uppercase types", () => {
    const out = toFirebaseSchema(PROFILE_FACTS_SCHEMA);
    expect(out.type).toBe("ARRAY");
    expect(out.items.type).toBe("OBJECT");
    expect(out.items.properties.key.type).toBe("STRING");
    expect(out.items.properties.category.enum).toBe(PROFILE_FACTS_SCHEMA.items.properties.category.enum);
    expect(out.items.required).toEqual(["key", "proposedValue", "category"]);
  });
  it("drops unsupported JSON Schema keywords", () => {
    const out = toFirebaseSchema(SUGGESTION_SCHEMA);
    const item = out.properties.suggestions.items;
    expect(item.additionalProperties).toBeUndefined();
    expect(item.properties.guidance.maxLength).toBeUndefined();
  });
  it("handles empty and non-object input", () => {
    expect(toFirebaseSchema(undefined)).toBeUndefined();
    expect(toFirebaseSchema("nope")).toBeUndefined();
  });
});

describe("createHybridPromptSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetHybridSessionForTests();
    delete self.FIREBASE_APPCHECK_DEBUG_TOKEN;
  });

  it("returns null when no local config file exists", async () => {
    loadFirebaseConfig.mockResolvedValue(null);
    expect(await createHybridPromptSession({ allowCloud: true })).toBeNull();
    expect(loadFirebaseBundle).not.toHaveBeenCalled();
  });

  it("returns null for a placeholder config", async () => {
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: { apiKey: "", projectId: "", appId: "" } });
    expect(await createHybridPromptSession({ allowCloud: true })).toBeNull();
    expect(loadFirebaseBundle).not.toHaveBeenCalled();
  });

  it("returns null when the bundle is missing", async () => {
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockRejectedValue(new Error("no vendor bundle"));
    expect(await createHybridPromptSession({ allowCloud: true })).toBeNull();
  });

  it("initializes Firebase with App Check debug token and PREFER_ON_DEVICE", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG, appCheckDebugToken: "tok-1" });
    loadFirebaseBundle.mockResolvedValue(firebase);

    const session = await createHybridPromptSession({ systemPrompt: "SYS", allowCloud: true });
    expect(session).not.toBeNull();
    expect(self.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe("tok-1");
    expect(firebase.initializeApp).toHaveBeenCalledWith(VALID_CONFIG);
    expect(firebase.initializeAppCheck).toHaveBeenCalled();
    expect(firebase.getGenerativeModel).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        mode: "PREFER_ON_DEVICE",
        onDeviceParams: {
          createOptions: { initialPrompts: [{ role: "system", content: [{ type: "text", value: "SYS" }] }] }
        },
        inCloudParams: { model: "gemini-3.5-flash-lite", generationConfig: { maxOutputTokens: 4096 }, systemInstruction: "SYS" }
      })
    );
    // No ignored top-level systemInstruction (SDK 12.19 drops it with a warning).
    const params = firebase.getGenerativeModel.mock.calls[0][1];
    expect(params.systemInstruction).toBeUndefined();
    expect(firebase.__model.initializeDeviceModel).toHaveBeenCalled();
  });

  it("reuses one Firebase app across sessions", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    await createHybridPromptSession({ allowCloud: true });
    await createHybridPromptSession({ allowCloud: true });
    expect(firebase.initializeApp).toHaveBeenCalledTimes(1);
  });

  it("prompt() maps responseConstraint to structured output and returns text", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });

    const text = await session.prompt("fill this", { responseConstraint: SUGGESTION_SCHEMA });
    expect(text).toBe('{"ok":true}');
    const request = firebase.__model.generateContent.mock.calls[0][0];
    expect(request.contents[0].parts[0].text).toBe("fill this");
    expect(request.generationConfig.responseMimeType).toBe("application/json");
    expect(request.generationConfig.responseSchema.type).toBe("OBJECT");
    expect(session.contextUsage).toBe(42);
  });

  it("prompt() without a constraint sends a bare string", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    await session.prompt("plain");
    expect(firebase.__model.generateContent).toHaveBeenCalledWith("plain");
  });

  it("promptStreaming yields delta chunks", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    let out = "";
    for await (const chunk of session.promptStreaming("hi")) out += chunk;
    expect(out).toBe("hello");
    expect(session.contextUsage).toBe(7);
  });

  it("destroy() marks the session destroyed", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    session.destroy();
    expect(session.destroyed).toBe(true);
  });

  it("creates one model per distinct responseConstraint with on-device constraint options", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ systemPrompt: "SYS", allowCloud: true });
    expect(firebase.getGenerativeModel).toHaveBeenCalledTimes(1); // default model

    await session.prompt("fill this", { responseConstraint: SUGGESTION_SCHEMA });
    expect(firebase.getGenerativeModel).toHaveBeenCalledTimes(2);
    const constraintParams = firebase.getGenerativeModel.mock.calls[1][1];
    // On-device leg gets the RAW JSON Schema via promptOptions.responseConstraint.
    expect(constraintParams.onDeviceParams.promptOptions.responseConstraint).toBe(SUGGESTION_SCHEMA);
    expect(constraintParams.onDeviceParams.createOptions.initialPrompts[0].role).toBe("system");

    // Same constraint reuses the cached model; a plain prompt uses the default.
    await session.prompt("again", { responseConstraint: SUGGESTION_SCHEMA });
    await session.prompt("plain");
    expect(firebase.getGenerativeModel).toHaveBeenCalledTimes(2);
  });

  it("survives on-device warm-up rejection without an unhandled rejection", async () => {
    const firebase = fakeFirebase();
    firebase.__model.initializeDeviceModel.mockReturnValue(Promise.reject(new Error("no nano here")));
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    expect(session).not.toBeNull();
    await new Promise((r) => setTimeout(r, 0)); // let the rejection settle through our catch
  });

  it("buildHybridParams keeps the cloud default model and omits empty legs", () => {
    const firebase = { InferenceMode: { PREFER_ON_DEVICE: "PREFER_ON_DEVICE", ONLY_ON_DEVICE: "ONLY_ON_DEVICE" } };
    expect(buildHybridParams(firebase, { allowCloud: true })).toEqual({
      mode: "PREFER_ON_DEVICE",
      inCloudParams: { model: "gemini-3.5-flash-lite", generationConfig: { maxOutputTokens: 4096 } } // always explicit: the SDK's built-in default is stale for new projects
    });
    const withSys = buildHybridParams(firebase, { systemPrompt: "SYS", allowCloud: true });
    expect(withSys.inCloudParams).toEqual({ model: "gemini-3.5-flash-lite", generationConfig: { maxOutputTokens: 4096 }, systemInstruction: "SYS" });
    expect(withSys.onDeviceParams.promptOptions).toBeUndefined();
  });
});

describe("cloud is opt-in", () => {
  it("buildHybridParams without allowCloud is ONLY_ON_DEVICE and builds no cloud leg", () => {
    const firebase = { InferenceMode: { PREFER_ON_DEVICE: "PREFER_ON_DEVICE", ONLY_ON_DEVICE: "ONLY_ON_DEVICE" } };
    const params = buildHybridParams(firebase, { systemPrompt: "SYS", allowCloud: false });
    expect(params.mode).toBe("ONLY_ON_DEVICE");
    expect(params.inCloudParams).toBeUndefined();
    expect(params.onDeviceParams.createOptions.initialPrompts[0].content[0].value).toBe("SYS");
  });

  it("buildHybridParams and createHybridPromptSession fail loudly when allowCloud is not a boolean", async () => {
    const firebase = { InferenceMode: { PREFER_ON_DEVICE: "P", ONLY_ON_DEVICE: "O" } };
    expect(() => buildHybridParams(firebase, {})).toThrow(/allowCloud/);
    await expect(createHybridPromptSession({})).rejects.toThrow(/allowCloud/);
  });

  it("a session created with allowCloud false never asks the SDK for a cloud leg", async () => {
    const firebase = fakeFirebase();
    loadFirebaseBundle.mockResolvedValue(firebase);
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    const session = await createHybridPromptSession({ systemPrompt: "SYS", allowCloud: false });
    expect(session.allowCloud).toBe(false);
    const params = firebase.getGenerativeModel.mock.calls[0][1];
    expect(params.mode).toBe("ONLY_ON_DEVICE");
    expect(params.inCloudParams).toBeUndefined();
  });

  it("with cloud off and no Prompt API, prompt and promptStreaming refuse before the SDK is called", async () => {
    const firebase = fakeFirebase();
    loadFirebaseBundle.mockResolvedValue(firebase);
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    const had = Object.getOwnPropertyDescriptor(globalThis, "LanguageModel");
    delete globalThis.LanguageModel;
    try {
      const session = await createHybridPromptSession({ allowCloud: false });
      await expect(session.prompt("hi")).rejects.toThrow(/nothing was sent/);
      await expect((async () => { for await (const _ of session.promptStreaming("hi")) { /* drain */ } })()).rejects.toThrow(/nothing was sent/);
      expect(firebase.__model.generateContent).not.toHaveBeenCalled();
      expect(firebase.__model.generateContentStream).not.toHaveBeenCalled();
    } finally {
      if (had) Object.defineProperty(globalThis, "LanguageModel", had);
    }
  });

  it("with cloud on and no Prompt API, the SDK is reached (cloud is the user's choice)", async () => {
    const firebase = fakeFirebase();
    loadFirebaseBundle.mockResolvedValue(firebase);
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    const session = await createHybridPromptSession({ allowCloud: true });
    await session.prompt("hi");
    expect(firebase.__model.generateContent).toHaveBeenCalled();
  });

  it("with cloud off, a failed prompt says nothing was sent and how to turn cloud on", async () => {
    const firebase = fakeFirebase();
    firebase.__model.generateContent.mockRejectedValue(new Error("on-device model unavailable"));
    loadFirebaseBundle.mockResolvedValue(firebase);
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    globalThis.LanguageModel = {};
    const session = await createHybridPromptSession({ allowCloud: false });
    try {
      await expect(session.prompt("hi")).rejects.toThrow();
    } finally {
      delete globalThis.LanguageModel;
    }
    expect(session.lastError).toMatch(/nothing was sent/);
    expect(session.lastError).toMatch(/Allow cloud AI/);
  });
});

  it("promptStreaming forwards the abort signal to the transport", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    const ctrl = new AbortController();
    const seen = [];
    for await (const chunk of session.promptStreaming("hi", { signal: ctrl.signal })) seen.push(chunk);
    expect(seen.join("")).toBe("hello");
    const [, opts] = firebase.__model.generateContentStream.mock.calls[0];
    expect(opts).toEqual({ signal: ctrl.signal });
  });

  it("promptStreaming stops delivering after Stop and records no failure", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    const ctrl = new AbortController();
    const seen = [];
    for await (const chunk of session.promptStreaming("hi", { signal: ctrl.signal })) {
      seen.push(chunk);
      ctrl.abort();
    }
    expect(seen).toEqual(["he"]);
    expect(session.lastError ?? null).toBeNull();
  });

  it("promptStreaming with an already-aborted signal delivers nothing", async () => {
    const firebase = fakeFirebase();
    loadFirebaseConfig.mockResolvedValue({ firebaseConfig: VALID_CONFIG });
    loadFirebaseBundle.mockResolvedValue(firebase);
    const session = await createHybridPromptSession({ allowCloud: true });
    const ctrl = new AbortController();
    ctrl.abort();
    const seen = [];
    for await (const chunk of session.promptStreaming("hi", { signal: ctrl.signal })) seen.push(chunk);
    expect(seen).toEqual([]);
    expect(session.lastError ?? null).toBeNull();
    expect(session.contextUsage ?? null).toBeNull();
  });
