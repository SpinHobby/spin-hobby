import { useEffect, useRef, useState } from "react";
import { shopDateTime, shopDateTimeToIso } from "../../shopTime.js";
import { announcementCleanText, announcementHasText } from "../storefront/announcement";
import type { BarLine } from "../storefront/layout";

/** A top-bar line as the owner is typing it; the times as the date-and-time boxes hold them, on the shop's clock (Calgary,
 *  "2026-12-22T23:59"), wherever the owner's computer is. */
export interface BarDraft {
  text: string;
  link: string;
  startsAt: string;
  endsAt: string;
}

export const toBarDraft = (line: BarLine | null | undefined): BarDraft => ({
  text: line?.text ?? "",
  link: line?.link ?? "",
  startsAt: line?.startsAt ? shopDateTime(line.startsAt) : "",
  endsAt: line?.endsAt ? shopDateTime(line.endsAt) : "",
});

/** The line the draft makes; blank text (or only invisible characters) is no line, as the server would store it. */
export const fromBarDraft = (d: BarDraft): BarLine | null =>
  announcementHasText(d.text)
    ? {
        text: announcementCleanText(d.text),
        link: d.link.trim() || null,
        startsAt: shopDateTimeToIso(d.startsAt),
        endsAt: shopDateTimeToIso(d.endsAt),
      }
    : null;

/** The draft behind a top-bar line's fields, and how to edit it. Reports the line it makes upward as it is typed. `toDraft` and
 *  `fromDraft` must be the same functions on every render. */
export function useBarDraft<T extends BarLine, D extends BarDraft>(
  value: T | null | undefined,
  onChange: (line: T | null) => void,
  toDraft: (line: T | null | undefined) => D,
  fromDraft: (draft: D) => T | null,
): [D, (patch: Partial<D>) => void] {
  const [draft, setDraft] = useState(() => toDraft(value));
  // what this form last reported: a different value from above (Reset, Use the default, a save) replaces the draft
  const sent = useRef(JSON.stringify(value ?? null));
  useEffect(() => {
    const now = JSON.stringify(value ?? null);
    if (now !== sent.current) {
      sent.current = now;
      setDraft(toDraft(value));
    }
  }, [value, toDraft]);
  const edit = (patch: Partial<D>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const line = fromDraft(next);
    sent.current = JSON.stringify(line);
    onChange(line);
  };
  return [draft, edit];
}
