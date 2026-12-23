import { Banner, Button, Dialog, EmptyState, Pagination, Skeleton, TextareaField, useToast } from "@/components";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CardAction, ProductCard, type CardActions } from "@/components/shop/ProductCards";
import { useAuth } from "../hooks";
import { dayLabel } from "../format";
import { productPath, useCart, useWishlist } from "@/v3/storefront/data";
import { addedMessage } from "../storefront/nudges";
import { NotifyDialog } from "../storefront/Overlays";
import type { Product } from "../types";
import "../../components/styles/tokens.scss";
import "./wishlist.scss";

const PAGE = 5;

export function Wishlist() {
  const navigate = useNavigate();
  const auth = useAuth();
  const wishlist = useWishlist(auth.user?.id ?? null, () => {});
  const cart = useCart();

  const [page, setPage] = useState(1);

  // which product the note dialog is open for (null = closed), and the text typed so far
  const [noteFor, setNoteFor] = useState<{ id: string | number; name: string } | null>(null);
  const [noteText, setNoteText] = useState("");
  const [notify, setNotify] = useState<Product | null>(null);

  const { toast, flash } = useToast();
  const [saving, setSaving] = useState(false);

  // newest first, exactly as the server returns it
  const items = wishlist.items;

  const a: CardActions = {
    currency: "CAD",
    inCart: (p) => cart.has(p.variationId),
    wished: () => true,
    onAdd: (p) => {
      cart.add(p);
      flash(
        addedMessage(p.status === "pre" ? "Pre-order added to cart" : "Added to cart", cart.subtotal, cart.subtotal + p.priceCents, "CAD"),
      );
    },
    onNotify: setNotify,
    onWish: wishlist.toggle,
    onOpen: (p) => navigate(productPath(p), { state: { product: p } }),
  };

  const visible = items.slice((page - 1) * PAGE, page * PAGE);
  const totalCents = items.reduce((sum, p) => sum + p.priceCents, 0);

  const openNote = (p: { id: string | number; name: string }) => {
    setNoteText("");
    setNoteFor(p);
  };
  const closeNote = () => setNoteFor(null);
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

  const share = async (p: Product) => {
    try {
      await navigator.clipboard.writeText(window.location.origin + productPath(p));
      flash("Link copied");
    } catch {
      flash("Couldn't copy the link");
    }
  };

  return (
    <>
      <div className="sf-hero__banner">
        <div className="sf-hero__copy">
          <h1 className="sf-hero__eyebrow">SAVED FOR YOU</h1>
          <h2>{items.length} items you love, waiting for you</h2>
          <p>Wishlist total: ${(totalCents / 100).toFixed(2)}</p>
        </div>
      </div>

      {wishlist.error ? (
        <Banner tone="error" action={{ label: "Retry", onClick: wishlist.retry }}>
          {wishlist.error}
        </Banner>
      ) : wishlist.loading ? (
        <div className="ui-kit-shop-list wishlist-skeletons">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} height={132} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing saved yet"
          action={
            <Button variant="ghost" onClick={() => navigate("/")}>
              Browse the shop
            </Button>
          }
        >
          Tap ♡ on any product to save it here.
        </EmptyState>
      ) : (
        <>
          <div className="ui-kit-shop-list">
            {visible.map((p) => (
              <ProductCard
                key={p.id}
                p={p}
                a={a}
                layout="horizontal"
                meta={p.addedAt && `Added ${dayLabel(p.addedAt)}`}
                actions={
                  <>
                    <CardAction onClick={() => openNote(p)}>Add a note</CardAction>
                    <CardAction icon label={`Share ${p.name}`} onClick={() => void share(p)}>
                      ↗
                    </CardAction>
                  </>
                }
                onRemove={(x) => wishlist.toggle(x)} // the bin: remove
              />
            ))}
          </div>
          <Pagination page={page} pageSize={PAGE} total={items.length} onPage={setPage} />
        </>
      )}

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
      {notify && (
        <NotifyDialog
          product={notify}
          email={auth.email}
          onClose={() => setNotify(null)}
          onDone={(m) => {
            setNotify(null);
            flash(m);
          }}
        />
      )}
      {toast && (
        <div className="sh-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}
