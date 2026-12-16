import { describe, it, expect } from "vitest";
import { describeTaskFailure } from "../extension/lib/model-download.js";

const FAKE_SECRET = "sk-FAKE0000000000000000000000";
const FAKE_BEARER = "Bearer FAKEtoken123456";

describe("describeTaskFailure redacts secrets", () => {
  const labels = ["Prompt", "Scan", "UX Audit", "Auto-Fill"];

  for (const label of labels) {
    it(`redacts raw messages for ${label}`, () => {
      const result = describeTaskFailure(new Error(`${FAKE_SECRET} and ${FAKE_BEARER}`), label);
      expect(result.startsWith(`${label} failed:`)).toBe(true);
      expect(result).not.toContain(FAKE_SECRET);
      expect(result).not.toContain("FAKEtoken123456");
    });
  }
});
