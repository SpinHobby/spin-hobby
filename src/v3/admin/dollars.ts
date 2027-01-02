/** "12.50" → 1250; anything else (more than two decimals, letters, nothing) → null. */
export const dollarsToCents = (text: string): number | null => {
  const t = text.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, part = ""] = t.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
};
