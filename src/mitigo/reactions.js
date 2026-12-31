export const REACTION_EMOJIS = ["👍", "❤️", "👀", "🎉", "✅", "❌", "‼️"];

export function isAllowedReaction(emoji) {
  return REACTION_EMOJIS.includes(String(emoji || ""));
}

export function normalizeReactions(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((x) => x && typeof x.userId === "string" && isAllowedReaction(x.emoji))
    .map((x) => ({ userId: x.userId, emoji: x.emoji }));
}

export function toggleReaction(list, userId, emoji) {
  const clean = normalizeReactions(list);
  if (!userId || !isAllowedReaction(emoji)) return clean;
  const idx = clean.findIndex((x) => x.userId === userId && x.emoji === emoji);
  if (idx >= 0) clean.splice(idx, 1);
  else clean.push({ userId, emoji });
  return clean;
}

export function reactionSummary(list, userId) {
  const clean = normalizeReactions(list);
  const by = new Map();
  for (const x of clean) {
    const cur = by.get(x.emoji) || { emoji: x.emoji, count: 0, byMe: false };
    cur.count++;
    if (x.userId === userId) cur.byMe = true;
    by.set(x.emoji, cur);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}
