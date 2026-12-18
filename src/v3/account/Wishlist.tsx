import { Pagination, Button, Dialog, TextareaField, useToast } from "@/components";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CardAction, ProductCard, type CardActions } from "@/components/shop/ProductCards";
import { useAuth } from "../hooks";
import { ALL, DEFAULT_AVAIL, productPath, useCart, useProducts, useWishlist, type Filters } from "@/v3/storefront/data";
import "./wishlist.scss";

// same starting filters as Storefront.tsx; defined outside the component so the object stays the same between renders
const FILTERS: Filters = {
  nav: "Home",
  category: ALL,
  categoryId: null,
  avail: DEFAULT_AVAIL,
  price: "Any",
  sort: "featured",
  query: "",
  series: null,
};

type ShareMode = "view" | "edit";

// most products one share link carries (every id sits in the address, and addresses have a length limit)
const MAX_SHARED = 100;

const SHARE_OPTIONS: { mode: ShareMode; label: string; description: string }[] = [
  { mode: "view", label: "View only", description: "Anyone with a link can view your list without making edits" },
  { mode: "edit", label: "View and edit", description: "Invited people can add or remove items from your list" },
];

export function Wishlist() {
  const navigate = useNavigate();
  const auth = useAuth();
  const wishlist = useWishlist(auth.user?.id ?? null, () => {});
  const cart = useCart();

  const [page, setPage] = useState(1);
  const [view, setView] = useState<"grid" | "row">("row");
  const PAGE = 5;

  // which product the note dialog is open for (null = closed), and the text typed so far
  const [noteFor, setNoteFor] = useState<{ id: string | number; name: string } | null>(null);
  const [noteText, setNoteText] = useState("");

  const { toast, flash } = useToast();
  const [saving, setSaving] = useState(false);

  // the saved ids -> the real products (the same way Storefront.tsx does it)
  const results = useProducts(FILTERS, wishlist.list);
  // keep only items still saved, so a removed item disappears right away
  const items = wishlist.list.length ? results.items.filter((p) => wishlist.ids.has(p.id)) : [];

  const a: CardActions = {
    currency: "CAD",
    inCart: (p) => cart.has(p.variationId),
    wished: (p) => wishlist.ids.has(p.id),
    onAdd: (p) => cart.add(p),
    onNotify: () => {},
    onWish: wishlist.toggle, // the heart: add or remove
    onOpen: (p) => navigate(productPath(p), { state: { product: p } }),
  };

  const visible = items.slice((page - 1) * PAGE, page * PAGE);
  const totalCents = items.reduce((sum, p) => sum + p.priceCents, 0);

  const openNote = (p: { id: string | number; name: string }) => {
    setNoteText("");
    setNoteFor({ id: p.id, name: p.name });
  };
  const closeNote = () => setNoteFor(null);

  // share dialog: which mode is currently selected
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMode, setShareMode] = useState<ShareMode>("view");

  // message shown inside the share dialog (instead of the page-level toast)
  const [shareNotice, setShareNotice] = useState<{ text: string; error: boolean } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showShareNotice = (text: string, error = false) => {
    clearTimeout(noticeTimer.current);
    setShareNotice({ text, error });
    noticeTimer.current = setTimeout(() => setShareNotice(null), 2500);
  };
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  // the product ids the open dialog shares: one item (that item's Share button) or the whole list (the Share button by Grid)
  const [shareIds, setShareIds] = useState<string[]>([]);

  const openShare = (ids: string[]) => {
    if (!auth.user) {
      flash("Sign in to share your list");
      return;
    }
    if (!ids.length) {
      flash("Save something to your list first");
      return;
    }
    setShareIds(ids.slice(0, MAX_SHARED));
    setShareMode("view");
    setShareNotice(null);
    setShareOpen(true);
  };
  const closeShare = () => {
    clearTimeout(noticeTimer.current);
    setShareNotice(null);
    setShareOpen(false);
  };

  // The link carries the list itself (the saved product ids), so it opens in any browser, incognito included, without
  // needing this browser's storage or a sign-in. "view" is open to everyone; "edit" asks the visitor to sign in first.
  const shareLink = (mode: ShareMode) =>
    `${window.location.origin}/wishlist/shared?access=${mode}&ids=${shareIds.map(encodeURIComponent).join(",")}`;

  const copyShareLink = async (mode: ShareMode) => {
    setShareMode(mode);
    try {
      await navigator.clipboard.writeText(shareLink(mode));
      showShareNotice("Link copied");
    } catch {
      showShareNotice("Unable to copy link", true);
    }
  };

  const inviteByEmail = (mode: ShareMode) => {
    setShareMode(mode);
    const subject = encodeURIComponent("Check out my wishlist");
    const body = encodeURIComponent(
      `${mode === "edit" ? "I've shared a wishlist with you (you'll need to sign in to open it)" : shareIds.length === 1 ? "Take a look at this item from my wishlist" : "Take a look at my wishlist"}: ${shareLink(mode)}`,
    );
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };
  const saveNote = async () => {
    if (!noteFor) return;
    setSaving(true);
    try {
      // await saveWishlistNote(noteFor.id, noteText.trim()); // you write this next
      closeNote();
      flash("Note added");
    } catch {
      // keep the dialog open so the user can try again
      flash("Unable to save note");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="sf-hero__banner">
        <div className="sf-hero__copy">
          <h1 className="sf-hero__eyebrow">SAVED FOR YOU</h1>
          <h2 className="">{items.length} items you love, waiting for you</h2>
          <p>Wishlist total: ${(totalCents / 100).toFixed(2)}</p>
        </div>
        <Button type="button" className="sf-cart-btn" variant="gold">
          Add all to cart
        </Button>
      </div>
      <div className="sf-hcard__actions wishlist-product">
        <div className="ad-chips" role="group" aria-label="Filter by status">
          <button type="button" className="sh-chip is-active">
            All · [counts]
          </button>
          <button type="button" className="sh-chip">
            Price drops · [counts]
          </button>
          <button type="button" className="sh-chip">
            Low stock · [counts]
          </button>
        </div>
        <div className="sf-hcard__end wishlist-views">
          <button type="button" className="sh-chip views-share" onClick={() => openShare(wishlist.list)}>
            ↗ Share
          </button>
          <button type="button" className={`sh-chip views-grid ${view === "grid" ? "is-active" : ""}`} onClick={() => setView("grid")}>
            Grid
          </button>
          <button type="button" className={`sh-chip views-row ${view === "row" ? "is-active" : ""}`} onClick={() => setView("row")}>
            Row
          </button>
        </div>
      </div>

      {items.length === 0 && <p className="ui-muted">{results.loading ? "Loading…" : "Tap ♡ on any product to save it here."}</p>}

      <div className="ui-kit-shop-list">
        {view === "grid" && (
          <div className="ui-kit-shop-grid">
            {visible.map((p) => (
              <ProductCard key={p.id} p={p} a={a} />
            ))}
          </div>
        )}

        {view === "row" && (
          <div className="ui-kit-shop-list">
            {visible.map((p) => (
              <ProductCard
                key={p.id}
                p={p}
                a={a}
                layout="horizontal"
                meta="Added recently"
                actions={
                  <>
                    <CardAction onClick={() => openNote(p)}>Add a note</CardAction>
                    <CardAction icon label={`Share ${p.name}`} onClick={() => openShare([p.id])}>
                      ↗
                    </CardAction>
                  </>
                }
                onRemove={(x) => wishlist.toggle(x)} // the bin: remove
              />
            ))}
          </div>
        )}
      </div>
      <Pagination page={page} pageSize={PAGE} total={items.length} onPage={setPage} />
      {noteFor && (
        <Dialog
          title={`Add a note to ${noteFor.name}`}
          size="md"
          onClose={closeNote}
          footer={
            <>
              <Button variant="ghost" onClick={closeNote}>
                Cancel
              </Button>
              <Button onClick={saveNote} loading={saving} disabled={!noteText.trim()}>
                Add note
              </Button>
            </>
          }
        >
          <TextareaField label="Note" rows={3} showCount maxLength={300} value={noteText} onChange={(e) => setNoteText(e.target.value)} />
        </Dialog>
      )}
      {shareOpen && (
        <Dialog title="Invite others to your list" size="md" onClose={closeShare}>
          <div className="wishlist-share">
            {shareNotice && (
              <p className={`wishlist-share__notice ${shareNotice.error ? "is-error" : "is-success"}`} role="status" aria-live="polite">
                {shareNotice.text}
              </p>
            )}
            <h3 className="wishlist-share__heading">Invite someone to</h3>
            {SHARE_OPTIONS.map((opt) => (
              <div key={opt.mode} className="wishlist-share__option" style={{ marginBottom: 24 }}>
                <button
                  type="button"
                  className={`sh-chip wishlist-share__mode ${shareMode === opt.mode ? "is-active" : ""}`}
                  aria-pressed={shareMode === opt.mode}
                  onClick={() => copyShareLink(opt.mode)}
                  style={{ textTransform: "uppercase" }}
                >
                  {opt.label}
                </button>
                <p className="ui-muted">{opt.description}</p>
                <div className="wishlist-share__actions" style={{ display: "flex", gap: 24, alignItems: "center" }}>
                  <button type="button" className="wishlist-share__link" onClick={() => copyShareLink(opt.mode)}>
                    🔗 Copy link
                  </button>
                  <button type="button" className="wishlist-share__link" onClick={() => inviteByEmail(opt.mode)}>
                    ✉ Invite by email
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Dialog>
      )}
      {toast}
    </>
  );
}

// the shared page shows sold-out items too: the owner chose them, so they are not hidden
const SHARED_FILTERS: Filters = { ...FILTERS, avail: { "In stock": true, "Pre-order": true, "Sold out": true } };

/**
 * The page a share link opens: /wishlist/shared?access=view|edit&ids=...
 * - view: open to everyone, signed in or not, in any browser. The list is in the link, and the products are read from the
 *   shop's public product list, so nothing depends on this browser's storage.
 * - edit: the visitor has to be signed in to see it.
 */
export function SharedWishlist() {
  const [params] = useSearchParams();
  const auth = useAuth();
  const edit = params.get("access") === "edit";
  const raw = params.get("ids") ?? "";
  const ids = useMemo(
    () =>
      raw
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, MAX_SHARED),
    [raw],
  );

  if (edit && !auth.user) {
    return (
      <div className="sf-wrap">
        <div className="sf-empty">
          <strong>Sign in to open this list</strong>
          <span>This list was shared with signed-in members only. Sign in, then open the link again.</span>
          <Link className="sh-btn sh-btn--gold" to="/account">
            Sign in
          </Link>
        </div>
      </div>
    );
  }
  if (!ids.length) {
    return (
      <div className="sf-wrap">
        <div className="sf-empty">
          <strong>This link has no list in it</strong>
          <span>It may have been cut short. Ask the sender to share it again.</span>
          <Link className="sh-btn sh-btn--ghost" to="/">
            Back to the shop
          </Link>
        </div>
      </div>
    );
  }
  return <SharedItems ids={ids} edit={edit} />;
}

function SharedItems({ ids, edit }: { ids: string[]; edit: boolean }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const cart = useCart();
  const { toast, flash } = useToast();
  // the visitor's own wishlist: a ♡ here saves the product for them (guests keep it in this browser)
  const mine = useWishlist(auth.user?.id ?? null, flash);
  const results = useProducts(SHARED_FILTERS, ids);
  const wanted = useMemo(() => new Set(ids), [ids]);
  const items = results.items.filter((p) => wanted.has(p.id));

  const a: CardActions = {
    currency: "CAD",
    inCart: (p) => cart.has(p.variationId),
    wished: (p) => mine.ids.has(p.id),
    onAdd: (p) => {
      cart.add(p);
      flash("Added to cart");
    },
    onNotify: () => {},
    onWish: mine.toggle,
    onOpen: (p) => navigate(productPath(p), { state: { product: p } }),
  };

  const saveAll = () => {
    const toSave = items.filter((p) => !mine.ids.has(p.id));
    toSave.forEach((p) => mine.toggle(p));
    flash(toSave.length ? `Saved ${toSave.length} to your wishlist` : "Already in your wishlist");
  };

  return (
    <div className="sf-wrap">
      <div className="sf-hero__banner">
        <div className="sf-hero__copy">
          <h1 className="sf-hero__eyebrow">SHARED LIST</h1>
          <h2>{results.loading && !items.length ? "Loading…" : `${items.length} item${items.length === 1 ? "" : "s"} shared with you`}</h2>
          <p>{edit ? "Shared with signed-in members" : "View only"}</p>
        </div>
        {edit && (
          <Button type="button" className="sf-cart-btn" variant="gold" onClick={saveAll}>
            Save all to my wishlist
          </Button>
        )}
      </div>

      {!results.loading && items.length === 0 && <p className="ui-muted">These items are no longer available.</p>}
      <div className="ui-kit-shop-list">
        {items.map((p) => (
          <ProductCard key={p.id} p={p} a={a} layout="horizontal" />
        ))}
      </div>
      {!results.loading && results.cursor && (
        <Button variant="ghost" onClick={results.loadMore} loading={results.loadingMore}>
          Show more
        </Button>
      )}
      {toast}
    </div>
  );
}
