import { CheckboxField, FormRow, TextField } from "../../components";
import { AnnouncementLine } from "../storefront/AnnouncementBar";
import { announcementProblems } from "../storefront/announcement";
import { ANNOUNCEMENT_MAX_TEXT, type Announcement } from "../storefront/layout";
import { BarPreview } from "./BarPreview";
import { fromBarDraft, toBarDraft, useBarDraft, type BarDraft } from "./barDraft";

interface Draft extends BarDraft {
  countdown: boolean;
}

const toDraft = (a: Announcement | null | undefined): Draft => ({ ...toBarDraft(a), countdown: a?.countdown ?? false });

/** The announcement the draft makes; blank text is no announcement: the free-shipping line stays. */
const fromDraft = (d: Draft): Announcement | null => {
  const line = fromBarDraft(d);
  return line && { ...line, countdown: d.countdown && !!d.endsAt };
};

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
  const [draft, edit] = useBarDraft(value, onChange, toDraft, fromDraft);
  const a = fromDraft(draft);
  const problems = announcementProblems(a);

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
          hint="Calgary time. Blank: as soon as it is saved."
          type="datetime-local"
          value={draft.startsAt}
          disabled={disabled || !draft.text.trim()}
          onChange={(e) => edit({ startsAt: e.target.value })}
        />
        <TextField
          label="Ends (optional)"
          hint="Calgary time. Blank: until you remove it."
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
        <BarPreview line={a} barOn={barOn} off="Top bar is off" ended="Ended: the free-shipping line shows">
          <AnnouncementLine announcement={a} key={JSON.stringify(a)} />
        </BarPreview>
      )}
    </div>
  );
}
