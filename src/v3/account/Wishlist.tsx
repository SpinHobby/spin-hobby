import { Pagination, Button, Dialog, TextareaField, useToast } from "@/components";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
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

  const openShare = () => {
    if (!auth.user) {
      flash("Sign in to share your list");
      return;
    }
    setShareMode("view");
    setShareOpen(true);
  };
  const closeShare = () => setShareOpen(false);

  // "view": public page, no sign-in needed. "edit": the shared route must require sign-in (see note in the route guard)
  const shareLink = (mode: ShareMode) => `${window.location.origin}/wishlist/shared/${auth.user?.id ?? ""}?access=${mode}`;

  const copyShareLink = async (mode: ShareMode) => {
    setShareMode(mode);
    try {
      await navigator.clipboard.writeText(shareLink(mode));
      flash("Link copied");
    } catch {
      flash("Unable to copy link");
    }
  };

  const inviteByEmail = (mode: ShareMode) => {
    setShareMode(mode);
    const subject = encodeURIComponent("Check out my wishlist");
    const body = encodeURIComponent(
      `${mode === "edit" ? "I'd like you to help with my wishlist (you'll need to sign in to edit it)" : "Take a look at my wishlist"}: ${shareLink(mode)}`,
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
                    <CardAction icon label={`Share ${p.name}`} onClick={openShare}>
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
