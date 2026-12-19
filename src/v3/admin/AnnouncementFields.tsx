import { useEffect, useRef, useState } from "react";
import { CheckboxField, FormRow, StatusBadge, TextField } from "../../components";
import { adTiming } from "../../components/shop/adRules";
import { AnnouncementLine, SHOP_TIME_ZONE } from "../storefront/AnnouncementBar";
import { announcementCleanText, announcementHasText, announcementProblems } from "../storefront/announcement";
import { ANNOUNCEMENT_MAX_TEXT, type Announcement } from "../storefront/layout";
import "./announcementFields.scss";

/** What the owner is typing; the times as the browser's date-and-time boxes hold them (local time, "2026-12-22T23:59"). */
interface Draft {
  text: string;
  link: string;
  startsAt: string;
  endsAt: string;
  countdown: boolean;
}

const two = (n: number) => String(n).padStart(2, "0");
/** An ISO time as a local date-and-time box value. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};
/** A local date-and-time box value as an ISO time (the browser reads it in the owner's own time zone). */
const fromLocal = (value: string) => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);

const toDraft = (a: Announcement | null | undefined): Draft => ({
  text: a?.text ?? "",
  link: a?.link ?? "",
  startsAt: toLocal(a?.startsAt ?? null),
  endsAt: toLocal(a?.endsAt ?? null),
  countdown: a?.countdown ?? false,
});

/** The announcement the draft makes; blank text (or only invisible characters) is no announcement: the free-shipping line stays,
 *  as the server would store it. */
const fromDraft = (d: Draft): Announcement | null =>
  announcementHasText(d.text)
    ? {
        text: announcementCleanText(d.text),
        link: d.link.trim() || null,
        startsAt: fromLocal(d.startsAt),
        endsAt: fromLocal(d.endsAt),
        countdown: d.countdown && !!d.endsAt,
      }
    : null;

/** A time as the shop's own clock reads it (Calgary), as the bar's end date is told to shoppers wherever they are. */
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: SHOP_TIME_ZONE,
    timeZoneName: "short",
  });

/**
 * Admin > Homepage > Page layout: the owner's own message for the shop's top bar, its dates, an optional countdown, and a preview
 * of the bar as shoppers will see it. Reports the announcement upward as it is typed (null while the text is blank).
 */
export function AnnouncementFields({
  value,
  onChange,
  disabled,
  barOn,
}: {
  value: Announcement | null | undefined;
  onChange: (a: Announcement | null) => void;
  disabled: boolean;
  /** Whether the top bar itself is switched on: off, the message cannot show either. */
  barOn: boolean;
}) {
  const [draft, setDraft] = useState(() => toDraft(value));
  // what this form last reported: a different value from above (Reset, Use the default, a save) replaces the draft
  const sent = useRef(JSON.stringify(value ?? null));
  useEffect(() => {
    const now = JSON.stringify(value ?? null);
    if (now !== sent.current) {
      sent.current = now;
      setDraft(toDraft(value));
    }
  }, [value]);
  const edit = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    const a = fromDraft(next);
    sent.current = JSON.stringify(a);
    onChange(a);
  };

  const a = fromDraft(draft);
  const problems = announcementProblems(a);
  const timing = a ? adTiming({ starts_at: a.startsAt, ends_at: a.endsAt }) : null;

  return (
    <div className="ad-annc">
      <TextField
        label="Top bar message"
        hint="Shows in place of the free-shipping line while it runs, on every shop page. Plain words; on a phone one line shows (about 45 characters, the rest cut off with …), with the countdown on a line of its own below it. Blank: no message."
        error={problems.text}
        value={draft.text}
        maxLength={ANNOUNCEMENT_MAX_TEXT}
        showCount
        placeholder="Order by Dec 22 with Express for Christmas"
        disabled={disabled}
        onChange={(e) => edit({ text: e.target.value })}
      />
      <TextField
        label="Link (optional)"
        hint="A page of the shop, like /products?group=preorders, or an https:// address."
        error={problems.link}
        value={draft.link}
        placeholder="/products?group=preorders"
        disabled={disabled || !draft.text.trim()}
        onChange={(e) => edit({ link: e.target.value })}
      />
      <FormRow>
        <TextField
          label="Starts (optional)"
          hint="Blank: as soon as it is saved."
          type="datetime-local"
          value={draft.startsAt}
          disabled={disabled || !draft.text.trim()}
          onChange={(e) => edit({ startsAt: e.target.value })}
        />
        <TextField
          label="Ends (optional)"
          hint="Blank: until you remove it."
          error={problems.endsAt}
          type="datetime-local"
          value={draft.endsAt}
          disabled={disabled || !draft.text.trim()}
          onChange={(e) => edit({ endsAt: e.target.value, countdown: e.target.value ? draft.countdown : false })}
        />
      </FormRow>
      <CheckboxField
        label="Show a countdown to the end"
        description={draft.endsAt ? "The time left, beside the message." : "Set an end time first."}
        checked={draft.countdown && !!draft.endsAt}
        disabled={disabled || !draft.text.trim() || !draft.endsAt}
        onChange={(e) => edit({ countdown: e.target.checked })}
      />
      {a && (
        <div className="ad-annc__preview">
          <div className="ad-annc__status">
            <span className="ad-muted ad-sm">Preview</span>
            {!barOn ? (
              <StatusBadge tone="warn">Top bar is off</StatusBadge>
            ) : timing === "live" ? (
              <StatusBadge tone="good">{a.endsAt ? `Showing until ${when(a.endsAt)}` : "Showing now"}</StatusBadge>
            ) : timing === "waiting" ? (
              <StatusBadge tone="info">{`Starts ${when(a.startsAt!)}`}</StatusBadge>
            ) : (
              <StatusBadge tone="neutral">Ended: the free-shipping line shows</StatusBadge>
            )}
          </div>
          {/* the shop's own top bar, so the owner sees the words, the link and the countdown as shoppers will (a picture only: its
              link would leave this unsaved form) */}
          <div className="sf-utility ad-annc__bar" inert>
            <div className="sf-utility__inner">
              <AnnouncementLine announcement={a} key={JSON.stringify(a)} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
