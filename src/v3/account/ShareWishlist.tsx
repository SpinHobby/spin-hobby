import { useEffect, useRef, useState } from "react";
import { Button, Dialog } from "@/components";
import { MAX_SHARED, wishlistLink, type ShareMode } from "./shareLink";
import "./wishlist.scss";

const SHARE_OPTIONS: { mode: ShareMode; label: string; description: string }[] = [
  { mode: "view", label: "Anyone with the link", description: "Opens for everyone, no account needed." },
  {
    mode: "members",
    label: "People who sign in",
    description: "Asks for a sign-in first (any account), then offers to save the whole list to their own wishlist.",
  },
];

/** "Share" on the wishlist: a link to the products on it now, to copy or to send from the shopper's own email app. */
export function ShareWishlist({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  // message shown inside the dialog (instead of the page-level toast)
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (text: string, error = false) => {
    clearTimeout(timer.current);
    setNotice({ text, error });
    timer.current = setTimeout(() => setNotice(null), 2500);
  };

  const link = (mode: ShareMode) => wishlistLink(window.location.origin, mode, ids);
  const copy = async (mode: ShareMode) => {
    try {
      await navigator.clipboard.writeText(link(mode));
      show("Link copied");
    } catch {
      show("Couldn't copy the link", true);
    }
  };
  const email = (mode: ShareMode) => {
    const text = mode === "members" ? "Take a look at my wishlist (you'll need to sign in to open it)" : "Take a look at my wishlist";
    window.location.href = `mailto:?subject=${encodeURIComponent("Check out my wishlist")}&body=${encodeURIComponent(`${text}: ${link(mode)}`)}`;
  };

  return (
    <Dialog title="Share your list" size="md" onClose={onClose}>
      <div className="wishlist-share">
        <p className="ui-muted">
          The link shows the items on your list now, not your name or notes. Items you save later aren't added to it.
          {ids.length > MAX_SHARED && ` It holds your newest ${MAX_SHARED} items.`}
        </p>
        {SHARE_OPTIONS.map((opt) => (
          <section key={opt.mode} aria-label={opt.label}>
            <h3>{opt.label}</h3>
            <p className="ui-muted">{opt.description}</p>
            <div className="wishlist-share__actions">
              <Button size="sm" variant="ghost" onClick={() => void copy(opt.mode)}>
                Copy link
              </Button>
              <Button size="sm" variant="ghost" onClick={() => email(opt.mode)}>
                Invite by email
              </Button>
            </div>
          </section>
        ))}
        <p className={`wishlist-share__notice ${notice?.error ? "is-error" : ""}`} role="status" aria-live="polite">
          {notice?.text}
        </p>
      </div>
    </Dialog>
  );
}
