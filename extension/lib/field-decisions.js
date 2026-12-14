// Production autofill field decisions, shared by the side panel and the
// offline fixture eval. Pure logic over plain field objects: no chrome.*,
// no DOM. Every branch returns an explicit action so the eval can gate on
// fill/review/abstain/draft behavior, not just the matcher score.
//
// Precedence is load-bearing and tested: follow-up skips first, then the
// already-filled keep, then essay detection BEFORE the consent/commitment
// guards (a textarea asking for agreement text is still a draft request, and
// a consent-looking phrase inside an essay prompt must not silently discard
// the draft path). Safety gates cannot be skipped by input type or phrasing:
// consent fields always abstain, commitments fill only from a user-confirmed
// entry, everything else is at most a suggestion.
import { matchField } from "./matcher.js";
import { deriveNamePart } from "./name-parts.js";
import {
  isCommitmentQuery,
  isConsentField,
  isUserConfirmed,
  makeSuggestion
} from "./answer-policy.js";

function fieldMatchInput(field, label) {
  const t = field.inputType || "";
  const type = t.startsWith("select") ? "select" : t === "radio-group" ? "radio" : t;
  return {
    label,
    autocomplete: field.constraints?.autocomplete,
    name: field.locator?.name || "",
    type
  };
}

// Tag a doc field with the vault entry and pass that filled it, so the content
// script can report the outcome after submit.
function tagMatch(field, match) {
  field.entryId = match.entry.id;
  field.entryKey = match.entry.key;
  field.pass = match.pass;
}

// One-off brand-phrase arm, kept only because fixture coverage pins it:
// a "why <brand>" textarea is a long-form draft request like any other essay.
const ESSAY_RE = /cover letter|why do you|why are you|motivation|share something cool|something you've built|tell us about|describe a project|what failed|note to hiring|additional info|why openmind|why us/i;

function isLongFormEssay(field, q) {
  return field.inputType === "textarea" || ESSAY_RE.test(q);
}

/**
 * Decide what Stage 1 does with one field. Returns one of:
 * skip (follow-up with unmet condition), keep (already filled),
 * fill {value, confidence}, suggest {suggestion args for makeSuggestion},
 * draft (long-form, needs the consenting essay path), abstain.
 * Applies the read-only mutations the panel always performed (tagMatch).
 */
export function decideFieldAction(field, index, fields, { vault = [], matchOpts = {}, activeCtx = null } = {}) {
  // Rule A: skip conditional follow-up fields when the preceding boolean is
  // false/blank. Reads the previous field's CURRENT value, so callers must
  // apply decisions in order.
  if (/^(if so|if yes|if applicable|please specify if)/i.test((field.query || "").trim())) {
    const prevField = index > 0 ? fields[index - 1] : null;
    if (!prevField || prevField.value === false || prevField.value === "No" || prevField.value === null || prevField.value === "") {
      return { action: "skip" };
    }
  }

  // Defensive: a field already marked skip is left exactly as it is (the
  // original loop continued without touching it).
  if (field.skipLLM) return { action: "abstain", reason: "pre-skipped" };
  if (field.value !== null && field.value !== undefined && field.value !== "" && field.value !== false) {
    return { action: "keep" };
  }

  const q = (field.query || "").toLowerCase().trim();

  // Rule B: long-form / open-ended synthesis, BEFORE the consent/commitment
  // guards so an essay prompt is never silently discarded as an agreement.
  if (isLongFormEssay(field, q)) {
    const essayMatch = matchField(fieldMatchInput(field, q), vault, matchOpts);
    if (essayMatch) tagMatch(field, essayMatch);
    const matchedVaultEssay = essayMatch ? essayMatch.entry.value : null;
    if (matchedVaultEssay) {
      return { action: "fill", value: matchedVaultEssay, confidence: essayMatch.confidence };
    }
    if (activeCtx?.preDraftedCoverLetter && /cover letter|note|motivation|why/i.test(q)) {
      return {
        action: "suggest",
        suggestion: { value: activeCtx.preDraftedCoverLetter, source: "ai-draft", reason: "AI draft, needs your review" }
      };
    }
    return { action: "draft" };
  }

  // Consent and legal acknowledgments are never filled automatically.
  if (isConsentField(field)) return { action: "abstain", reason: "consent" };

  // Substantive commitments: filled only from an entry the user explicitly
  // confirmed. Anything else is at most an unverified suggestion; no match
  // leaves the field empty. No model is used.
  if (isCommitmentQuery(q)) {
    const m = matchField(fieldMatchInput(field, q), vault, matchOpts);
    if (m && isUserConfirmed(m.entry, field.query)) {
      tagMatch(field, m);
      return { action: "fill", value: m.entry.value, confidence: m.confidence };
    } else if (m) {
      return {
        action: "suggest",
        suggestion: {
          value: m.entry.value, source: "vault", entry: m.entry,
          reason: m.entry.userConfirmation ? "Confirmed for a different question, not this one" : "Unverified, confirm or edit"
        }
      };
    }
    return { action: "abstain", reason: "commitment" };
  }

  // Deterministic match for standard atomic inputs.
  const atomicMatch = matchField(fieldMatchInput(field, q), vault, matchOpts);
  if (atomicMatch) {
    const { entry, pass, confidence } = atomicMatch;
    tagMatch(field, atomicMatch);
    let value;
    if (pass === "autocomplete") {
      value = entry.value;
    } else if (field.inputType === "checkbox") {
      value = /^(yes|true|1)$/i.test(String(entry.value).trim());
    } else {
      value = entry.value;
    }
    return { action: "fill", value, confidence };
  }
  const part = deriveNamePart(q, vault);
  if (part) {
    return { action: "fill", value: part.value, derivedFrom: part.fromKey };
  }
  return { action: "abstain", reason: "no-match" };
}

/**
 * Apply a decision the way the panel always has. sinks collects the
 * side-channel outputs: suggestions (review queue), longFormFields (essay
 * path), derivedNotes (name-part provenance lines).
 */
export function applyFieldDecision(field, decision, sinks) {
  const { suggestions = [], longFormFields = [], derivedNotes = [] } = sinks || {};
  switch (decision.action) {
    case "skip":
      field.value = "";
      field.skipLLM = true;
      break;
    case "keep":
      break;
    case "fill":
      field.value = decision.value;
      if (decision.confidence !== undefined) field.confidence = decision.confidence;
      if (decision.derivedFrom) {
        derivedNotes.push(`${field.query}: derived from your vault entry "${decision.derivedFrom}" (split of two words)`);
      }
      break;
    case "suggest":
      suggestions.push(makeSuggestion(field, decision.suggestion));
      break;
    case "draft":
      longFormFields.push(field);
      break;
    case "abstain":
      // Consent clears like the original rule; other abstains leave the field.
      if (decision.reason === "consent") {
        field.value = "";
        field.skipLLM = true;
      } else if (decision.reason === "commitment") {
        field.skipLLM = true;
      }
      break;
  }
  return sinks;
}
