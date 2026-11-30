import { describe, it, expect } from "vitest";
import { runFieldDraft } from "../extension/lib/draft-field.js";

// Mirrors the Auto-Fill loop: one request per essay field.
async function draftAll(fields, request, signal) {
  const out = [];
  for (const f of fields) {
    const d = await runFieldDraft(() => request(f), signal);
    out.push(d.error ? { f, failed: d.error.message } : { f, text: d.text });
  }
  return out;
}

describe("runFieldDraft", () => {
  it("keeps earlier drafts when a later field fails and still tries the rest", async () => {
    const seen = [];
    const res = await draftAll(["a", "b", "c", "d"], async (f) => {
      seen.push(f);
      if (f === "c") throw new Error("Failed to fetch");
      return `draft ${f}`;
    });
    expect(seen).toEqual(["a", "b", "c", "d"]);
    expect(res).toEqual([
      { f: "a", text: "draft a" },
      { f: "b", text: "draft b" },
      { f: "c", failed: "Failed to fetch" },
      { f: "d", text: "draft d" }
    ]);
  });

  it("rethrows when the run was cancelled, so a cancel stops everything", async () => {
    const ac = new AbortController();
    const seen = [];
    await expect(
      draftAll(["a", "b", "c"], async (f) => {
        seen.push(f);
        if (f === "b") {
          ac.abort();
          throw new Error("aborted");
        }
        return "ok";
      }, ac.signal)
    ).rejects.toThrow("aborted");
    expect(seen).toEqual(["a", "b"]);
  });
});
