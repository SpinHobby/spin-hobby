import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Banner, Button, ConfirmDialog } from "../../components";
import { api } from "../../lib/api";
import { shopDate } from "./shopTime";
import { SIGNUPS_KEY, computerName, heardFromName, type Signup } from "./tractionText";

const PAGE = 10;

/**
 * Inside the "Gleamshelf sign-ups" card: who asked for the app on gleamshelf.com, the latest first, with what the site's privacy page
 * promises anyone who writes in: "Stop news" (they stay on the list for the download) and "Delete" (gone for good, so it asks first).
 * Neither sends an email. Developers: server src/modules/gleamshelf-updates/gleamshelf-signups.controller.ts.
 */
export function SignupList({ signups }: { signups: Signup[] }) {
  const queryClient = useQueryClient();
  const [shown, setShown] = useState(PAGE);
  const [asking, setAsking] = useState<Signup | null>(null);
  // the totals and the copied text come from the same list, so a change reads it again; also after a failure, as the sign-up may be gone
  const onSettled = () => queryClient.invalidateQueries({ queryKey: SIGNUPS_KEY });
  const stopNews = useMutation({
    mutationFn: (s: Signup) => api(`/gleamshelf/signups/${s.id}/stop-news`, { method: "POST" }),
    onSettled,
  });
  const remove = useMutation({
    mutationFn: (s: Signup) => api(`/gleamshelf/signups/${s.id}`, { method: "DELETE" }),
    onSettled: async () => {
      await onSettled();
      setAsking(null);
    },
  });
  const busy = stopNews.isPending || remove.isPending;

  return (
    <>
      {stopNews.error && (
        <Banner tone="error" onDismiss={stopNews.reset}>
          News was not stopped for {stopNews.variables.email}: {stopNews.error.message}
        </Banner>
      )}
      {remove.error && (
        <Banner tone="error" onDismiss={remove.reset}>
          {remove.variables.email} was not deleted: {remove.error.message}
        </Banner>
      )}
      <ul className="ad-signups" aria-label="Sign-ups">
        {signups.slice(0, shown).map((s) => (
          <li key={s.id}>
            <div className="ad-signups__who">
              <span className="ad-strong">{s.email}</span>
              <span className="ad-muted ad-sm">
                {s.shopName} · {s.sells} · {computerName(s.computer)}
              </span>
              <span className="ad-muted ad-sm">
                {shopDate(s.consentedAt)} · {s.news ? "wants news" : "no news"}
                {s.heardFrom && ` · heard: ${heardFromName(s.heardFrom)}`}
              </span>
            </div>
            <div className="ad-row-gap">
              {s.news && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Stop news for ${s.email}`}
                  loading={stopNews.isPending && stopNews.variables.id === s.id}
                  disabled={busy}
                  onClick={() => stopNews.mutate(s)}
                >
                  Stop news
                </Button>
              )}
              <Button variant="danger" size="sm" aria-label={`Delete ${s.email}`} disabled={busy} onClick={() => setAsking(s)}>
                Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {signups.length > shown && (
        <Button variant="ghost" size="sm" onClick={() => setShown(shown + PAGE)}>
          Show more ({signups.length - shown} left)
        </Button>
      )}
      {asking && (
        <ConfirmDialog
          title="Delete this sign-up?"
          message={
            <p>
              Everything <b>{asking.email}</b> ({asking.shopName}) sent on gleamshelf.com is deleted. This cannot be undone.
            </p>
          }
          confirmLabel="Delete sign-up"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}
