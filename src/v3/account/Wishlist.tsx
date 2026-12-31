import { Banner, Button, Dialog, EmptyState, Pagination, Skeleton, TextareaField, useToast } from "@/components";
import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { CardAction, ProductCard, type CardActions } from "@/components/shop/ProductCards";
import { useAuth } from "../hooks";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { dayLabel, discountPct, normalizeStatus, price } from "../format";
import { isOn } from "@/features";
import { productPath, useCart, useWishlist } from "@/v3/storefront/data";
import { addedMessage } from "../storefront/nudges";
import { NotifyDialog } from "../storefront/Overlays";
import type { Product } from "../types";
import { ShareWishlist } from "./ShareWishlist";
import "../../components/styles/tokens.scss";
import "./wishlist.scss";

const PAGE = 5;

type FilterKey = "all" | "drops" | "low" | "pre" | "sold";

/** The chips above the list (flag "wishlistFilters"). `empty` is what the page says when nothing saved matches. */
const FILTER_TABS: { key: FilterKey; label: string; empty: string; test: (p: Product) => boolean }[] = [
  { key: "all", label: "All", empty: "", test: () => true },
  { key: "drops", label: "Price drops", empty: "Nothing you saved is on sale right now.", test: (p) => discountPct(p) > 0 },
  {
    key: "low",
    label: "Low stock",
    empty: "Nothing you saved is running low right now.",
    test: (p) => normalizeStatus(p.status) === "low",
  },
  {
    key: "pre",
    label: "Pre-order",
    empty: "Nothing you saved is a pre-order right now.",
    test: (p) => normalizeStatus(p.status) === "pre",
  },
  { key: "sold", label: "Sold", empty: "Nothing you saved has sold out.", test: (p) => normalizeStatus(p.status) === "out" },
];

// what notes.controller.ts sends back: the signed-in user's note on one product (null when there is none)
type Note = { id: string; productId: string; body: string; createdAt: string; updatedAt: string };
type NoteResponse = { success: boolean; note: Note | null };

// GET, POST and DELETE /notes: the server answers each shopper with their own notes only
const fetchNote = (productId: string) => api<NoteResponse>(`/notes?productId=${encodeURIComponent(productId)}`);
const saveWishlistNote = (productId: string, body: string) =>
  api<NoteResponse>("/notes", { method: "POST", body: JSON.stringify({ productId, note: body }) });
const deleteWishlistNote = (productId: string) => api(`/notes/${encodeURIComponent(productId)}`, { method: "DELETE" });
// one shopper's note on one product: the account is part of the key, so the next person to sign in here never sees it
const noteKey = (userId: string | undefined, productId: string) => ["notes", userId, productId];

export function Wishlist() {
  const navigate = useNavigate();
  const auth = useAuth();
  const wishlist = useWishlist(auth.user?.id ?? null, () => {});
  const cart = useCart();

  const [page, setPage] = useState(1);

  // which product the note dialog is open for (null = closed), and the text typed so far
  const [noteFor, setNoteFor] = useState<{ id: string; name: string } | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteError, setNoteError] = useState("");
  const [notify, setNotify] = useState<Product | null>(null);

  const { toast, flash } = useToast();
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);

  const client = useQueryClient();

  // the stored note being read in the "View note" dialog (null = closed)
  const [viewNote, setViewNote] = useState<{ id: string; name: string; body: string } | null>(null);

  const [filter, setFilter] = useState<FilterKey>("all");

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

  const activeTab = FILTER_TABS.find((t) => t.key === filter)!;
  const filtered = items.filter(activeTab.test);
  const lastPage = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, lastPage);
  const visible = filtered.slice((current - 1) * PAGE, current * PAGE);

  const pick = (key: FilterKey) => {
    setFilter(key);
    setPage(1);
  };

  const totalCents = items.reduce((sum, p) => sum + p.priceCents, 0);

  // the shopper's own notes on the products of this page (flag "wishlistNotes"; one GET per visible product)
  const noteQueries = useQueries({
    queries: visible.map((p) => ({
      queryKey: noteKey(auth.user?.id, p.id),
      queryFn: () => fetchNote(p.id),
      enabled: !!auth.user && isOn("wishlistNotes"),
    })),
  });
  // product id -> its stored note text, null when it has none; missing until the server has said which, so a note is never replaced unseen
  const storedNotes = new Map<string, string | null>();
  visible.forEach((p, i) => {
    const answer = noteQueries[i]?.data;
    if (answer) storedNotes.set(p.id, answer.note?.body ?? null);
  });

  const openNote = (p: { id: string; name: string }, text = "") => {
    setNoteText(text);
    setNoteError("");
    setNoteFor(p);
  };
  const closeNote = () => setNoteFor(null);
  const saveNote = async () => {
    if (!noteFor) return;
    const { id } = noteFor;
    setSaving(true);
    setNoteError("");
    try {
      const answer = await saveWishlistNote(id, noteText.trim());
      client.setQueryData(noteKey(auth.user?.id, id), answer);
      closeNote();
      flash("Note saved");
    } catch (e) {
      // keep the dialog open so the user can try again
      setNoteError(errorMessage(e) || "The note couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };
  const deleteNote = async () => {
    if (!viewNote) return;
    const { id } = viewNote;
    setSaving(true);
    setNoteError("");
    try {
      await deleteWishlistNote(id);
      client.setQueryData(noteKey(auth.user?.id, id), { success: true, note: null });
      setViewNote(null);
      flash("Note deleted");
    } catch (e) {
      setNoteError(errorMessage(e) || "The note couldn't be deleted.");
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
          <p>Wishlist total: {price(totalCents, "CAD", { code: false })}</p>
        </div>
        {isOn("wishlistShare") && items.length > 0 && (
          <Button variant="gold" className="sf-cart-btn" onClick={() => setSharing(true)}>
            ↗ Share
          </Button>
        )}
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
          {isOn("wishlistFilters") && (
            <div className="ad-chips wishlist-filters" role="group" aria-label="Filter by status">
              {FILTER_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`sh-chip ${filter === t.key ? "is-active" : ""}`}
                  aria-pressed={filter === t.key}
                  onClick={() => pick(t.key)}
                >
                  {t.label} · {items.filter(t.test).length}
                </button>
              ))}
            </div>
          )}
          {filtered.length === 0 && <p className="ui-muted">{activeTab.empty}</p>}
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
                    {storedNotes.get(p.id) === null && <CardAction onClick={() => openNote(p)}>Add a note</CardAction>}
                    {storedNotes.get(p.id) && (
                      <CardAction
                        onClick={() => {
                          setNoteError("");
                          setViewNote({ id: p.id, name: p.name, body: storedNotes.get(p.id) ?? "" });
                        }}
                      >
                        View note
                      </CardAction>
                    )}
                    <CardAction icon label={`Share ${p.name}`} onClick={() => void share(p)}>
                      ↗
                    </CardAction>
                  </>
                }
                onRemove={(x) => wishlist.toggle(x)} // the bin: remove
              />
            ))}
          </div>
          <Pagination page={current} pageSize={PAGE} total={filtered.length} onPage={setPage} />
        </>
      )}

      {noteFor && (
        <Dialog
          title={`Your note on ${noteFor.name}`}
          size="md"
          onClose={closeNote}
          footer={
            <>
              <Button variant="ghost" onClick={closeNote}>
                Cancel
              </Button>
              <Button onClick={saveNote} loading={saving} disabled={!noteText.trim()}>
                Save note
              </Button>
            </>
          }
        >
          <TextareaField
            label="Note"
            error={noteError}
            rows={3}
            showCount
            maxLength={300}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
          />
          <p className="ui-muted">Only you can see it.</p>
        </Dialog>
      )}
      {viewNote && (
        <Dialog
          title={`Your note on ${viewNote.name}`}
          size="md"
          onClose={() => setViewNote(null)}
          footer={
            <>
              <Button variant="danger" onClick={() => void deleteNote()} loading={saving}>
                Delete
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setViewNote(null);
                  openNote(viewNote, viewNote.body);
                }}
              >
                Edit
              </Button>
              <Button onClick={() => setViewNote(null)}>Close</Button>
            </>
          }
        >
          <p className="wishlist-note">{viewNote.body}</p>
          {noteError && <p className="wishlist-share__notice is-error">{noteError}</p>}
        </Dialog>
      )}
      {sharing && <ShareWishlist ids={wishlist.list} onClose={() => setSharing(false)} />}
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
