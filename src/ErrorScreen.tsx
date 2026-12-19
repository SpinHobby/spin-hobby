import { Component, type ErrorInfo, type ReactNode } from "react";
import "./components/styles/tokens.scss";
import "./ErrorScreen.scss";
import { Button } from "./components/actions/Button";
import { Card } from "./components/layout/Card";
import { reportError } from "./lib/analytics";
import { isChunkLoadError, isReloading, reloadOnce } from "./lib/staleRelease";
import { SUPPORT_EMAIL } from "./v3/links";
import { recentPlacedOrder } from "./v3/checkout/lastOrder";

type Props = {
  children: ReactNode;
  /** Show nothing instead of the card: for extras the page works without, like the server-status banner. */
  quiet?: boolean;
};
type State = { failed: boolean; reloading: boolean };

/**
 * Catches anything that breaks while a page is shown (every route, the lazy-loaded ones too, and the admin) so the shopper sees what
 * happened and a way back instead of a blank page. A page whose code failed to download (a tab open across a release) reloads once
 * first (src/lib/staleRelease.ts). Needs nothing from the API, which may be what failed. The browser's Back and Forward buttons clear
 * it, so a shopper whose checkout broke can step back to the cart.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, reloading: false };

  // decided here, before anything is drawn, so a page that is about to reload never flashes the card first
  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, reloading: isReloading() || (isChunkLoadError(error) && reloadOnce()) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (isReloading()) return;
    const e = error instanceof Error ? error : new Error(String(error));
    reportError(e.message, `${e.stack ?? ""}\n\nComponent stack:${info.componentStack ?? ""}`);
  }

  componentDidUpdate(_: Props, prev: State) {
    if (this.state.failed && !prev.failed) window.addEventListener("popstate", this.recover);
  }

  componentWillUnmount() {
    window.removeEventListener("popstate", this.recover);
  }

  /** Back or Forward moved to another page: show it again instead of the card. */
  private recover = () => {
    if (isReloading()) return;
    window.removeEventListener("popstate", this.recover);
    this.setState({ failed: false, reloading: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    // reloading for a new release: a blank moment, not an error the shopper has to read
    if (this.state.reloading || isReloading() || this.props.quiet) return null;
    return <ErrorScreen />;
  }
}

/**
 * What a shopper sees when the page broke: what happened in plain words, Reload, the way home and who to write to. Right after an order
 * was placed in this browser (src/v3/checkout/lastOrder.ts) it says the order went through and links to its status instead, because
 * checkout has already emptied the cart and a reload must not look like the way to buy again.
 */
export function ErrorScreen() {
  const admin = window.location.pathname.startsWith("/admin");
  const placed = admin ? null : recentPlacedOrder();
  // staff on a broken admin page have no cart; the rest of the card reads the same for them
  const reload = admin ? "Reloading usually fixes it." : "Your cart is saved, and reloading usually fixes it.";
  return (
    <main className="sh es">
      <Card padded className="es-card">
        <div role="alert" className="es-body">
          <h1>Something went wrong on our side</h1>
          {placed ? (
            <>
              <p>
                This page stopped working, but your order #{placed} was placed. Check your email for the confirmation, and follow the order
                on its status page. There is no need to order again.
              </p>
              <a className="sh-btn ui-btn ui-btn-lg ui-btn--full" href={`/order-status?order=${placed}`}>
                See your order status
              </a>
            </>
          ) : (
            <>
              <p>This page stopped working. {reload} If it keeps happening, write to us and we'll sort it out.</p>
              <Button size="lg" fullWidth onClick={() => window.location.reload()}>
                Reload the page
              </Button>
            </>
          )}
          <p className="es-links">
            <a href="/">Go to the home page</a>
            <span aria-hidden> · </span>
            <a href={`mailto:${SUPPORT_EMAIL}${placed ? `?subject=Order%20%23${placed}` : ""}`}>{SUPPORT_EMAIL}</a>
          </p>
        </div>
      </Card>
    </main>
  );
}
