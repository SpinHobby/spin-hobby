import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Banner, Button, Card, Spinner, useToast } from "@/components";
import { ProductCard, type CardActions } from "@/components/shop/ProductCards";
import { useAuth } from "../hooks";
import { useDocumentHead } from "../seo";
import { SignInPanel } from "../SignIn";
import { addedMessage } from "../storefront/nudges";
import { NotifyDialog } from "../storefront/Overlays";
import { ALL, productPath, useCart, useProducts, useWishlist, type Filters } from "../storefront/data";
import type { Product } from "../types";
import { sharedIds } from "./shareLink";
import "./wishlist.scss";

// sold-out items show too: the owner of the list chose them, so they are not hidden
const SHARED_FILTERS: Filters = {
  nav: "Home",
  category: ALL,
  categoryId: null,
  avail: { "In stock": true, "Pre-order": true, "Sold out": true },
  price: "Any",
  sort: "featured",
  query: "",
  series: null,
};

/**
 * The page a share link opens: /wishlist/shared?access=view|members&ids=... (ShareWishlist.tsx makes the link).
 * - view: open to everyone, signed in or not, in any browser. The list is in the link, and the products are read from the
 *   shop's public product list, so nothing about the sender is asked for or shown.
 * - members: the visitor signs in first, and can then save the whole list.
 */
export default function SharedWishlist() {
  const [params] = useSearchParams();
  const auth = useAuth();
  const members = params.get("access") === "members";
  const raw = params.get("ids");
  const ids = useMemo(() => sharedIds(raw), [raw]);
  useDocumentHead({
    title: "Shared list | Spin Hobby",
    description: "A list of Spin Hobby items someone shared with you.",
    path: "/wishlist/shared",
    noindex: true,
  });

  if (!ids.length) {
    return (
      <main className="wishlist-shared">
        <div className="sf-empty">
          <strong>This link has no list in it</strong>
          <span>It may have been cut short. Ask the sender to share it again.</span>
          <Link className="sh-btn sh-btn--ghost" to="/">
            Back to the shop
          </Link>
        </div>
      </main>
    );
  }
  if (members && !auth.user) {
    return (
      <main className="wishlist-shared">
        {auth.ready ? (
          <Card title="Sign in to open this list" padded>
            <SignInPanel returnPath={`${window.location.pathname}${window.location.search}`} allowSignup />
          </Card>
        ) : (
          <Spinner />
        )}
      </main>
    );
  }
  return <SharedItems ids={ids} members={members} />;
}

function SharedItems({ ids, members }: { ids: string[]; members: boolean }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const cart = useCart();
  const { toast, flash } = useToast();
  const [notify, setNotify] = useState<Product | null>(null);
  // the visitor's own wishlist: a ♡ here saves the product for them (guests keep it in this browser)
  const mine = useWishlist(auth.user?.id ?? null, flash);
  const results = useProducts(SHARED_FILTERS, ids);
  const { items, loadMore } = results;
  // the whole list, page after page (a link holds a hundred items at most), so "Save all" really is all of it
  const more = Boolean(results.cursor) && !results.loading && !results.error;
  useEffect(() => {
    if (more) loadMore();
  }, [more, loadMore]);

  const a: CardActions = {
    currency: "CAD",
    inCart: (p) => cart.has(p.variationId),
    wished: (p) => mine.ids.has(p.id),
    onAdd: (p) => {
      cart.add(p);
      flash(
        addedMessage(p.status === "pre" ? "Pre-order added to cart" : "Added to cart", cart.subtotal, cart.subtotal + p.priceCents, "CAD"),
      );
    },
    onNotify: setNotify,
    onWish: mine.toggle,
    onOpen: (p) => navigate(productPath(p), { state: { product: p } }),
  };

  const saveAll = () => {
    const toSave = items.filter((p) => !mine.ids.has(p.id));
    toSave.forEach((p) => mine.toggle(p));
    flash(toSave.length ? `Saved ${toSave.length} to your wishlist` : "Already in your wishlist");
  };

  return (
    <main className="wishlist-shared">
      <div className="sf-hero__banner">
        <div className="sf-hero__copy">
          <h1 className="sf-hero__eyebrow">SHARED LIST</h1>
          <h2>
            {results.loading && !items.length ? "Loading…" : `${results.total} item${results.total === 1 ? "" : "s"} shared with you`}
          </h2>
        </div>
        {members && items.length > 0 && (
          <Button className="sf-cart-btn" variant="gold" onClick={saveAll} disabled={!mine.loaded || Boolean(results.cursor)}>
            Save all to my wishlist
          </Button>
        )}
      </div>

      {results.error ? (
        <Banner tone="error" action={{ label: "Retry", onClick: results.retry }}>
          {results.error}
        </Banner>
      ) : (
        !results.loading && items.length === 0 && <p className="ui-muted">These items are no longer available.</p>
      )}
      <div className="ui-kit-shop-list">
        {items.map((p) => (
          <ProductCard key={p.id} p={p} a={a} layout="horizontal" />
        ))}
      </div>
      {results.loadingMore && <Spinner />}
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
    </main>
  );
}
