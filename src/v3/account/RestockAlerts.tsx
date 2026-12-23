import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Banner, Button, Card, EmptyState, Skeleton } from "@/components";
import { useAnnouncer } from "@/components/hooks";
import { MiniRow, type CardActions } from "@/components/shop/ProductCards";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/query";
import { productPath } from "../storefront/data";
import type { Product } from "../types";
import "./restockAlerts.scss";

/** One "Notify me" the shopper is waiting on, as GET /alerts/mine returns it: the alert's own id, and the product. */
interface RestockAlert {
  id: string;
  product: Product;
}

const nothing = () => {};

/** What the shopper asked to be emailed about when it is back in stock, each with a way to stop waiting. */
export function RestockAlerts({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // the account is in the key, so the next person to sign in here never sees this one's alerts
  const queryKey = ["alerts", "mine", userId];
  const alerts = useQuery({
    queryKey,
    queryFn: () => api<{ alerts: RestockAlert[] }>("/alerts/mine").then((r) => r.alerts),
    // "Notify me" is pressed on the shop's pages, so coming back here always asks again
    staleTime: 0,
  });
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const say = useAnnouncer();
  const list = useRef<HTMLDivElement>(null);

  const cancel = async (id: string) => {
    setCancelling(id);
    setError(null);
    try {
      await api(`/alerts/${id}`, { method: "DELETE" });
      queryClient.setQueryData<RestockAlert[]>(queryKey, (waiting) => waiting?.filter((a) => a.id !== id));
      say("Alert cancelled.");
      // the pressed button goes with its row, so the keyboard would be sent back to the top of the page
      list.current?.focus({ preventScroll: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCancelling(null);
    }
  };

  // a MiniRow without its cart button only opens the product
  const actions: CardActions = {
    currency: "CAD",
    inCart: () => false,
    wished: () => false,
    onAdd: nothing,
    onNotify: nothing,
    onWish: nothing,
    onOpen: (p) => navigate(productPath(p), { state: { product: p } }),
  };

  return (
    <Card title="Back-in-stock alerts" padded>
      {error && (
        <Banner tone="error" onDismiss={() => setError(null)}>
          {error}
        </Banner>
      )}
      {alerts.error && (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void alerts.refetch() }}>
          {errorMessage(alerts.error)}
        </Banner>
      )}
      {alerts.isPending && <Skeleton height={66} />}
      {alerts.data && (
        <div ref={list} tabIndex={-1} data-focus-start="">
          {alerts.data.length === 0 ? (
            <EmptyState>You're not waiting for anything.</EmptyState>
          ) : (
            <ul className="acct-alerts">
              {alerts.data.map(({ id, product }) => (
                <li key={id}>
                  <MiniRow p={product} a={actions} />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Cancel the alert for ${product.name}`}
                    loading={cancelling === id}
                    disabled={cancelling !== null}
                    onClick={() => void cancel(id)}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
