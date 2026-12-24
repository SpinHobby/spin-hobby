import { CheckboxField, FormRow, TextField } from "../../components";
import { SponsorMark } from "../storefront/SponsorBadge";
import { sponsorProblems } from "../storefront/announcement";
import { SPONSOR_MAX_TEXT, type Sponsor } from "../storefront/layout";
import { BarPreview } from "./BarPreview";
import { fromBarDraft, toBarDraft, useBarDraft, type BarDraft } from "./barDraft";

interface Draft extends BarDraft {
  allowed: boolean;
}

const toDraft = (s: Sponsor | null | undefined): Draft => ({ ...toBarDraft(s), allowed: s?.allowed ?? false });

const fromDraft = (d: Draft): Sponsor | null => {
  const line = fromBarDraft(d);
  return line && { ...line, allowed: d.allowed };
};

/**
 * Admin > Homepage > Page layout: the sponsorship badge in the shop's top bar, its dates, the tick that the event has allowed it, and
 * a preview. Reports the badge upward as it is typed (null while the text is blank).
 */
export function SponsorFields({
  value,
  onChange,
  disabled,
  barOn,
}: {
  value: Sponsor | null | undefined;
  onChange: (s: Sponsor | null) => void;
  disabled: boolean;
  /** Whether the top bar itself is switched on: off, the badge cannot show either. */
  barOn: boolean;
}) {
  const [draft, edit] = useBarDraft(value, onChange, toDraft, fromDraft);
  const s = fromDraft(draft);
  const problems = sponsorProblems(s);
  const blank = disabled || !s;
  return (
    <div className="ad-annc">
      <TextField
        label="Sponsor badge"
        error={problems.text}
        value={draft.text}
        maxLength={SPONSOR_MAX_TEXT}
        showCount
        placeholder="Sponsor of ..."
        disabled={disabled}
        // the event allowed the words it saw: other words (another event's name) need the tick again
        onChange={(e) => edit({ text: e.target.value, allowed: false })}
      />
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        A small badge in the top bar, beside its message, only for an event the shop really sponsors. It is hidden while the top bar is off.
        On a phone about 20 characters show, the rest cut off with …. Blank: no badge.
      </p>
      <TextField
        label="Badge link (optional)"
        hint="A page of the shop, like /events, or an https:// address."
        error={problems.link}
        value={draft.link}
        placeholder="/events"
        disabled={blank}
        onChange={(e) => edit({ link: e.target.value })}
      />
      <FormRow>
        <TextField
          label="Badge starts (optional)"
          hint="Calgary time. Blank: as soon as it is saved."
          type="datetime-local"
          value={draft.startsAt}
          disabled={blank}
          onChange={(e) => edit({ startsAt: e.target.value })}
        />
        <TextField
          label="Badge ends (optional)"
          hint="Calgary time. Blank: until you remove it."
          error={problems.endsAt}
          type="datetime-local"
          value={draft.endsAt}
          disabled={blank}
          onChange={(e) => edit({ endsAt: e.target.value })}
        />
      </FormRow>
      <CheckboxField
        label="The event has allowed us to say this"
        description={problems.allowed}
        checked={draft.allowed}
        disabled={blank}
        onChange={(e) => edit({ allowed: e.target.checked })}
      />
      {s && (
        <BarPreview line={s} barOn={barOn} off="Top bar is off: no badge" ended="Ended: no badge">
          <SponsorMark sponsor={s} />
        </BarPreview>
      )}
    </div>
  );
}
