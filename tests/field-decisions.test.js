// Precedence tests for the shared Stage 1 decision layer: safety gates
// cannot be skipped by input type or phrasing, and overlapping
// classifications resolve to the documented action.
import { describe, expect, it } from "vitest";
import { applyFieldDecision, decideFieldAction } from "../extension/lib/field-decisions.js";

const VAULT = [
  { id: "basics.email", key: "Email Address", value: "ada@example.com", aliases: ["email"] },
  { id: "identity.name", key: "Full Name", value: "Ada Lovelace", aliases: ["full name", "name"] },
  { id: "prefs.work_auth", key: "Work Authorization", value: "Yes", aliases: ["work authorization", "authorized to work"] }
];
const OPTS = { vault: VAULT, matchOpts: { learned: [], host: "x.example.test" } };
const F = (over = {}) => ({ query: "", inputType: "text", value: null, constraints: {}, locator: {}, ...over });
const decide = (field, ctx = OPTS, fields = null) => decideFieldAction(field, 0, fields || [field], ctx);

describe("decision precedence", () => {
  it("follow-up skips when the previous answer is negative, fills otherwise", () => {
    const prev = F({ query: "Are you employed?", value: "No" });
    expect(decide(F({ query: "If so, employer name?" }), OPTS, [prev, F({})]).action).toBe("skip");
    const prevYes = F({ query: "Are you employed?", value: "Yes" });
    const r = decideFieldAction(F({ query: "If so, employer name?" }), 1, [prevYes, F({ query: "If so, employer name?" })], OPTS);
    expect(r.action).not.toBe("skip");
  });

  it("already-filled fields are kept, never re-decided", () => {
    expect(decide(F({ query: "Email", value: "x@y.zz" })).action).toBe("keep");
  });

  it("an essay textarea drafts even without a vault match", () => {
    expect(decide(F({ query: "Why do you want to work here?", inputType: "textarea" })).action).toBe("draft");
  });

  it("the one-off brand arm is a draft like any essay, pinned by coverage", () => {
    expect(decide(F({ query: "Why OpenMind?", inputType: "textarea" })).action).toBe("draft");
  });

  it("an essay with a vault match fills deterministically", () => {
    const r = decide(F({ query: "Share something you've built", inputType: "textarea" }), {
      vault: [...VAULT, { id: "x", key: "Built", value: "A robot", aliases: ["share something you've built"] }],
      matchOpts: OPTS.matchOpts
    });
    expect(r.action).toBe("fill");
  });

  it("a consent-looking textarea is still a draft request, not a silent discard", () => {
    expect(decide(F({ query: "Tell us about your agreement to the terms", inputType: "textarea" })).action).toBe("draft");
  });

  it("a consent checkbox abstains and is marked skip", () => {
    const field = F({ query: "I agree to the Terms and Privacy Policy", inputType: "checkbox", semanticCategory: "legal.consent" });
    const r = decide(field, OPTS);
    expect(r.action).toBe("abstain");
    const sinks = { suggestions: [], longFormFields: [], derivedNotes: [] };
    applyFieldDecision(field, r, sinks);
    expect(field.skipLLM).toBe(true);
    expect(field.value).toBe("");
  });

  it("a commitment fills only from a user-confirmed entry", () => {
    const confirmed = {
      id: "prefs.work_auth", key: "Work Authorization", value: "Yes", aliases: ["work authorization", "authorized to work"],
      userConfirmation: { by: "user", value: "Yes", at: "2026-01-01T00:00:00.000Z", scope: "Are you authorized to work here?" }
    };
    const r = decide(F({ query: "Are you authorized to work here?" }), { vault: [confirmed], matchOpts: OPTS.matchOpts });
    expect(r.action).toBe("fill");
    expect(r.value).toBe("Yes");
  });

  it("a commitment with an unconfirmed match becomes a suggestion, never a fill", () => {
    const r = decide(F({ query: "Are you authorized to work here?" }), OPTS);
    expect(r.action).toBe("suggest");
    expect(r.suggestion.value).toBe("Yes");
    const sinks = { suggestions: [], longFormFields: [], derivedNotes: [] };
    const field = F({ query: "Are you authorized to work here?" });
    applyFieldDecision(field, r, sinks);
    expect(field.value ?? null).toBeNull();
    expect(sinks.suggestions).toHaveLength(1);
  });

  it("a checkbox coerces a matched value to boolean", () => {
    const field = F({ query: "Email me", inputType: "checkbox" });
    const r = decide(field, { vault: [{ id: "c", key: "Contact", value: "Yes", aliases: ["email me"] }], matchOpts: OPTS.matchOpts });
    expect(r.action).toBe("fill");
    expect(r.value).toBe(true);
    applyFieldDecision(field, r, {});
    expect(field.value).toBe(true);
  });

  it("a pre-skipped field is left exactly as it is", () => {
    const field = F({ query: "Email", value: "kept@example.com", skipLLM: true });
    const r = decide(field, OPTS);
    expect(r.action).toBe("abstain");
    applyFieldDecision(field, r, {});
    expect(field.value).toBe("kept@example.com");
  });

  it("a stored pre-draft is offered as a suggestion, never a silent fill", () => {
    const r = decide(F({ query: "Cover letter", inputType: "textarea" }), {
      ...OPTS, activeCtx: { preDraftedCoverLetter: "Dear team," }
    });
    expect(r.action).toBe("suggest");
    expect(r.suggestion.source).toBe("ai-draft");
  });

  it("apply routes draft fields to the essay path and fills atomic ones", () => {
    const sinks = { suggestions: [], longFormFields: [], derivedNotes: [] };
    const essay = F({ query: "Why us?", inputType: "textarea" });
    applyFieldDecision(essay, decide(essay), sinks);
    expect(sinks.longFormFields).toEqual([essay]);
    const atomic = F({ query: "Email" });
    applyFieldDecision(atomic, decide(atomic), sinks);
    expect(atomic.value).toBe("ada@example.com");
  });
});
