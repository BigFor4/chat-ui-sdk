import { describe, expect, it } from "vitest";
import { usageSegments } from "../../packages/chat-ui/src/components/UsageMeter";

describe("quota icon segments", () => {
  it("maps each quota independently and warns at 50% and 20% remaining", () => {
    const segments = usageSegments({
      alert: null,
      window: {
        usedTokens: 10,
        remainingTokens: 90,
        limit: 100,
        hours: 5,
        resetsAt: null,
      },
      policy: { monthlyTokens: 200, messagesPerHour: 10, monthlyUsd: 40 },
      user: { tokens: 100 },
      messages: { used: 8, limit: 10, resetsAt: "" },
      company: { usd: 40 },
    });
    expect(segments.map(({ level }) => level)).toEqual([
      "normal",
      "warning",
      "critical",
      "critical",
    ]);
    expect(segments.map(({ remaining }) => remaining)).toEqual([
      0.9,
      0.5,
      expect.closeTo(0.2),
      0,
    ]);
    expect(new Set(segments.map(({ name }) => name)).size).toBe(4);
  });
  it("clamps over-limit or unconfigured quotas without NaN", () => {
    expect(usageSegments()).toEqual([]);
    expect(
      usageSegments({
        alert: 100,
        messages: { used: 20, limit: 10, resetsAt: "" },
      })[0].remaining,
    ).toBe(0);
    expect(
      usageSegments({
        alert: null,
        messages: { used: 0, limit: 0, resetsAt: "" },
      })[0].remaining,
    ).toBe(0);
  });
});
