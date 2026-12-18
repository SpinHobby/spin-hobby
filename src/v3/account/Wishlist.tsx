import { Pagination, Button, Dialog, TextareaField, useToast } from "@/components";
import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { CardAction, ProductCard, type CardActions } from "@/components/shop/ProductCards";
import { useAuth } from "../hooks";
import { api } from "../../lib/api"; // same helper Checkout.tsx uses (it knows the server's address)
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

// what notes.controller.ts sends back: the signed-in user's note on one product (null when there is none)
type Note = { id: string; productId: string; body: string; createdAt: string; updatedAt: string };
type NoteResponse = { success: boolean; note: Note | null };

// GET /notes?productId=... and POST /notes, through the same api() helper Checkout.tsx uses
const fetchNote = (productId: string) => api<NoteResponse>(`/notes?productId=${encodeURIComponent(productId)}`);
const saveWishlistNote = (productId: string, body: string) =>
  api<NoteResponse>("/notes", { method: "POST", body: JSON.stringify({ productId, note: body }) });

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

  const client = useQueryClient();

  // the stored note being read in the "View note" dialog (null = closed)
  const [viewNote, setViewNote] = useState<{ name: string; body: string } | null>(null);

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

  // ask the backend which products on this page already have a stored note (one GET per visible product, row view only)
  const noteQueries = useQueries({
    queries: visible.map((p) => ({
      queryKey: ["notes", String(p.id)],
      queryFn: () => fetchNote(String(p.id)),
      enabled: !!auth.user && view === "row",
    })),
  });
  // product id -> its stored note text; a product with no stored note is missing from the map
  const storedNotes = new Map<string, string>();
  visible.forEach((p, i) => {
    const note = noteQueries[i]?.data?.note;
    if (note) storedNotes.set(String(p.id), note.body);
  });

  const openNote = (p: { id: string | number; name: string }) => {
    setNoteText("");
    setNoteFor({ id: p.id, name: p.name });
  };
  const closeNote = () => setNoteFor(null);
  const saveNote = async () => {
    if (!noteFor) return;
    setSaving(true);
    try {
      await saveWishlistNote(String(noteFor.id), noteText.trim());
      // the saved note changed, so any cached copy of it is stale
      void client.invalidateQueries({ queryKey: ["notes"] });
      closeNote();
      flash("Note added");
    } catch (e) {
      // keep the dialog open so the user can try again
      flash(e instanceof Error && e.message ? e.message : "Unable to save note");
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
                    {storedNotes.has(String(p.id)) && (
                      <CardAction onClick={() => setViewNote({ name: p.name, body: storedNotes.get(String(p.id)) ?? "" })}>
                        View note
                      </CardAction>
                    )}
                    <CardAction icon label={`Share ${p.name}`} onClick={() => {}}>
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
      {viewNote && (
        <Dialog
          title={`Your note on ${viewNote.name}`}
          size="md"
          onClose={() => setViewNote(null)}
          footer={<Button onClick={() => setViewNote(null)}>Close</Button>}
        >
          <p style={{ whiteSpace: "pre-wrap" }}>{viewNote.body}</p>
        </Dialog>
      )}
      {toast}
    </>
  );
}
