/** Same rule as the server: UPC-A, EAN-8, EAN-13 / JAN and GTIN-14, with a correct check digit. */
const LENGTHS = new Set([8, 12, 13, 14]);

/** Whether the last digit is the GS1 check digit of the others (the same sum for every GTIN length). */
function checkDigitOk(digits: string) {
  let sum = 0;
  for (let i = digits.length - 2, weight = 3; i >= 0; i--, weight = weight === 3 ? 1 : 3) sum += Number(digits[i]) * weight;
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

export function cleanBarcode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits) || !LENGTHS.has(digits.length)) return null;
  return checkDigitOk(digits) ? digits : null;
}

/**
 * A UPC / JAN typed or scanned on Admin > Product lists: 8, 12 or 13 digits once spaces and dashes are dropped (empty clears it). Unlike
 * cleanBarcode, a wrong check digit is only a warning there: the number is still saved, as the server does.
 */
export function checkUpc(raw: string): { digits: string; error: string | null; warning: string | null } {
  const digits = raw.replace(/[\s-]/g, "");
  if (!digits) return { digits, error: null, warning: null };
  if (!/^\d+$/.test(digits)) return { digits, error: "Digits only", warning: null };
  if (![8, 12, 13].includes(digits.length)) return { digits, error: `${digits.length} digits: a UPC / JAN has 8, 12 or 13`, warning: null };
  // the same words as the server's warning once it is saved
  return {
    digits,
    error: null,
    warning: checkDigitOk(digits) ? null : "The last digit (check digit) doesn't match: check the number was typed or scanned right.",
  };
}
