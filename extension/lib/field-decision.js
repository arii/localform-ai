import { isCommitmentQuery, isConsentField, isUserConfirmed } from "./answer-policy.js";
import { matchField } from "./matcher.js";
import { deriveNamePart } from "./name-parts.js";

const FOLLOW_UP = /^(if so|if yes|if applicable|please specify if)/i;
const ESSAY = /cover letter|why do you|why are you|motivation|share something cool|something you've built|tell us about|describe a project|what failed|note to hiring|additional info|why us|why this role/i;
const ATTESTATION = /\b(?:i (?:agree|consent|acknowledge|certify|accept|have read)|(?:do you|please|you must) (?:agree|consent|acknowledge|certify|accept))\b/i;

function matchInput(field, label) {
  const t = field.inputType || "";
  const type = t.startsWith("select") ? "select" : t === "radio-group" ? "radio" : t;
  return { label, autocomplete: field.constraints?.autocomplete, name: field.locator?.name || "", type };
}

export function decideField(field, { previous, vault, matchOpts, preDraftedCoverLetter } = {}) {
  const query = (field.query || "").toLowerCase().trim();
  if (FOLLOW_UP.test(query) && (!previous || [false, "No", null, ""].includes(previous.value))) {
    return { action: "abstain", reason: "inactive-follow-up", clear: true };
  }
  if (field.skipLLM || (field.value != null && field.value !== "" && field.value !== false)) {
    return { action: "abstain", reason: "leave-unchanged" };
  }
  if (isConsentField(field) || ATTESTATION.test(query)) {
    return { action: "abstain", reason: "consent", clear: true };
  }

  const match = matchField(matchInput(field, query), vault, matchOpts);
  if (isCommitmentQuery(query)) {
    if (!match) return { action: "abstain", reason: "unmatched-commitment", clear: true };
    if (!isUserConfirmed(match.entry, field.query)) {
      return {
        action: "review",
        value: match.entry.value,
        entry: match.entry,
        clear: true,
        reason: match.entry.userConfirmation ? "Confirmed for a different question, not this one" : "Unverified, confirm or edit"
      };
    }
    return { action: "fill", value: match.entry.value, match };
  }

  if (field.inputType === "textarea" || ESSAY.test(query)) {
    if (match?.entry.value) return { action: "fill", value: match.entry.value, match };
    if (preDraftedCoverLetter && /cover letter|note|motivation|why/i.test(query)) {
      return { action: "review", value: preDraftedCoverLetter, reason: "AI draft, needs your review" };
    }
    return { action: "draft" };
  }

  if (match) {
    const value = field.inputType === "checkbox" && match.pass !== "autocomplete"
      ? /^(yes|true|1)$/i.test(String(match.entry.value).trim())
      : match.entry.value;
    return { action: "fill", value, match };
  }
  const part = deriveNamePart(query, vault);
  return part ? { action: "fill", ...part } : { action: "abstain", reason: "unmatched" };
}
