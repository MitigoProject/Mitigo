import { describe, expect, it } from "vitest";

import {
  isAllowedReaction,
  normalizeReactions,
  reactionSummary,
  toggleReaction,
} from "@/mitigo/reactions.js";

describe("comment reactions", () => {
  it("toggles the current user's reaction on and off", () => {
    const once = toggleReaction([], "u1", "👍");
    expect(once).toEqual([{ userId: "u1", emoji: "👍" }]);
    expect(toggleReaction(once, "u1", "👍")).toEqual([]);
    expect(toggleReaction(once, "u2", "👍")).toHaveLength(2);
  });

  it("rejects emojis outside the allowlist and junk rows", () => {
    expect(isAllowedReaction("🔥")).toBe(false);
    expect(isAllowedReaction("❤️")).toBe(true);
    expect(isAllowedReaction("✅")).toBe(true);
    expect(isAllowedReaction("❌")).toBe(true);
    expect(isAllowedReaction("‼️")).toBe(true);
    expect(toggleReaction([], "u1", "🔥")).toEqual([]);
    expect(normalizeReactions([{ userId: "u1", emoji: "🔥" }, null, { emoji: "👍" }])).toEqual([]);
    expect(normalizeReactions(undefined)).toEqual([]);
  });

  it("summarizes counts with byMe flags, biggest first", () => {
    const list = [
      { userId: "u1", emoji: "👍" },
      { userId: "u2", emoji: "👍" },
      { userId: "u1", emoji: "❤️" },
    ];
    expect(reactionSummary(list, "u2")).toEqual([
      { emoji: "👍", count: 2, byMe: true },
      { emoji: "❤️", count: 1, byMe: false },
    ]);
  });
});
