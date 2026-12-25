import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFile, api } from "../../lib/api";
import { Button, Card, Stats } from "../../components";
import { shopDay } from "./shopTime";

interface Counts {
  confirmed: number;
  pending: number;
  unsubscribed: number;
  bySource: { source: string; confirmed: number; pending: number; unsubscribed: number }[];
}

const SOURCE_LABEL: Record<string, string> = {
  footer: "Shop footer (home, sections, products)",
  "content-page": "Content pages' footer (Events, About, Help)",
  home: "Home page",
  product: "Product pages",
  "sold-out": "Sold-out pages",
  account: "Account page",
  convention: "Conventions",
};

/**
 * Admin > Dashboard (owner only): the shop's email list. How many have confirmed, are waiting to confirm, or unsubscribed, by where they
 * signed up, and a CSV of the confirmed ones (each row with its consent record and its own unsubscribe link): the same people Admin >
 * Send news emails (Broadcasts.tsx). Pressing any stop link after confirming counts as unsubscribed. Server: src/modules/mailing-list, docs/EMAIL.md.
 */
export function EmailList({ flash }: { flash: (m: string) => void }) {
  const counts = useQuery({ queryKey: ["admin", "mailing-list"], queryFn: () => api<Counts>("/admin/mailing-list") });
  const [exporting, setExporting] = useState(false);
  if (!counts.data) return null; // loading, or an API without the list yet: nothing rather than an error on the dashboard
  const c = counts.data;

  async function exportCsv() {
    setExporting(true);
    try {
      const { blob } = await apiFile("/admin/mailing-list/export", {}, { fallbackError: "The list could not be exported." });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `spin-hobby-email-list-${shopDay()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      flash((error as Error).message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <Card
      title="Email list"
      padded
      action={
        <Button variant="ghost" size="sm" onClick={exportCsv} loading={exporting} disabled={!c.confirmed}>
          Export confirmed (CSV)
        </Button>
      }
    >
      <Stats
        items={[
          { label: "Confirmed", value: c.confirmed, note: "on the list" },
          { label: "Waiting to confirm", value: c.pending, note: "not on the list yet" },
          { label: "Unsubscribed", value: c.unsubscribed, note: "with any stop link" },
        ]}
      />
      {c.bySource.length ? (
        <p className="ad-muted ad-sm" style={{ margin: "12px 0 0" }}>
          {c.bySource.map((s) => `${SOURCE_LABEL[s.source] ?? s.source}: ${s.confirmed} confirmed`).join(" · ")}
        </p>
      ) : (
        <p className="ad-muted ad-sm" style={{ margin: "12px 0 0" }}>
          No one has signed up yet. The sign-up is in the site footer.
        </p>
      )}
    </Card>
  );
}
