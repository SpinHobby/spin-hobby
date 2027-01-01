/*
 * The email and address checkout keeps in the browser, and whose they are: on a shared computer they never pass from one account to the
 * next. Kept free of imports, since signing out (src/lib/api.ts) uses it on every page.
 */

export const EMAIL_KEY = "spinhobby-checkout-email";
export const ADDRESS_KEY = "spinhobby-checkout-address";
/** The account they belong to, in lower case; "" for a guest's. Not there: kept by an earlier version, which didn't note whose. */
const OWNER_KEY = "spinhobby-checkout-owner";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked
  }
};

/** The shopper signed out, or someone else signed in: nothing typed at checkout stays for the next person. */
export function forgetSavedDetails() {
  try {
    for (const key of [EMAIL_KEY, ADDRESS_KEY, OWNER_KEY]) localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}

export function keepOwner(owner: string) {
  try {
    localStorage.setItem(OWNER_KEY, owner);
  } catch {
    /* storage blocked */
  }
}

/**
 * Called as checkout opens, before it reads what was kept: forgets another account's details, and returns whose the rest are. `account`
 * is the one signed in, in lower case, or "". Null: an earlier version kept them under another email than the account's, so they may or
 * may not be this person's.
 */
export function openSavedDetails(account: string): string | null {
  const owner = read(OWNER_KEY);
  if (owner && account && owner !== account) {
    forgetSavedDetails();
    return account;
  }
  if (owner === null && account) {
    let email = "";
    try {
      email = String(JSON.parse(read(EMAIL_KEY) ?? '""')).toLowerCase();
    } catch {
      /* not readable: as if empty */
    }
    if (email && email.trim() !== account) return null;
  }
  return account || owner || "";
}
