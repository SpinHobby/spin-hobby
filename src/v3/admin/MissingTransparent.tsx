import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { Banner, Button, Card, CheckboxField, DataTable, type Column } from "../../components";
import { adminPhoto } from "../photo";
import type { Ctx } from "./Screens";
import { SkippedProducts, type SkippedProduct } from "./SkippedProducts";
import { MISSING_KEY } from "./transparentCandidates";

interface Item {
  itemId: string;
  name: string;
  photoUrl: string;
}
/** The products of one kind: `total` counts them all, `items` names the first few hundred. */
interface Group {
  total: number;
  items: Item[];
}
/** What GET /admin/product-backgrounds/transparent-candidates returns (the server's product-backgrounds.service.ts). */
export interface Missing {
  inProgress: number;
  ready: Group;
  turnedDown: Group;
  drawn: Group;
  bakedIn: Group;
  otherFirstPhoto: Group;
  notInSquare: Group;
}

/** The most products the server takes in one batch. */
const GROUP_SIZE = 100;
/** Twice the width of the photo in a row. */
const PHOTO_WIDTH = 96;

/** The kinds whose products can be ticked. Only the first starts ticked: a person decided about the others before. */
const TICKABLE = [
  { kind: "ready", title: "Not on the shop background yet", note: "" },
  {
    kind: "turnedDown",
    title: "Turned down before",
    note: "Someone chose not to use a new photo of these, or brought the old photo back. Tick the ones worth another try.",
  },
  {
    kind: "drawn",
    title: "Already a clean product photo",
    note: "The photo computer drew these. Cutting one out can spoil it, above all a picture that keeps the box art.",
  },
] as const;
/** The kinds that are only named: this run cannot help them, so each says what does. */
const NAMED = [
  {
    kind: "bakedIn",
    reason:
      "cut out already, with a background of their own. To change all of them, press “Shop background” above, then “Make them transparent”; that also changes the ones where someone chose the white square",
  },
  {
    kind: "otherFirstPhoto",
    reason:
      "their first photo in Square is not on the website, and that is the one this run would change. Improve them in each product's Photos",
  },
  { kind: "notInSquare", reason: "their photos are kept in our own database, not in Square. Change them in each product's own photo area" },
] as const;

const products = (n: number) => `${n} product${n === 1 ? "" : "s"}`;
const photos = (n: number) => `${n} photo${n === 1 ? "" : "s"}`;

const COLUMNS: Column<Item>[] = [
  {
    key: "photo",
    header: "Photo",
    width: "48px",
    render: (i) => <img className="ad-missing__photo" {...adminPhoto(i.photoUrl, PHOTO_WIDTH)} alt="" loading="lazy" />,
  },
  { key: "name", header: "Product", width: "minmax(0, 1fr)", render: (i) => i.name },
];

interface Sent {
  queued: number;
  alreadyQueued: number;
  skipped: SkippedProduct[];
  /** The groups the server did not take. */
  failed: { products: number; error: string }[];
}

/**
 * Admin > Photos: the products whose main photo is not on the shop background yet. The ticked ones go to the photo computer in groups, to
 * be cut out from their real photo (never drawn). Each result waits on the check screen like any other: sending changes no product.
 */
export function MissingTransparent({ ctx, onSent }: { ctx: Ctx; onSent: () => void }) {
  const queryClient = useQueryClient();
  const missing = useQuery({
    queryKey: MISSING_KEY,
    queryFn: () => api<Missing>("/admin/product-backgrounds/transparent-candidates"),
    // the server reads every product for this, so not again on each visit: what changes it on the Photos screen refreshes it (MISSING_KEY)
    staleTime: 5 * 60_000,
  });
  const [open, setOpen] = useState(false);
  /** The products ticked or unticked by hand; the others are as their kind starts. */
  const [byHand, setByHand] = useState<Record<string, boolean>>({});
  const [enlarge, setEnlarge] = useState(true);
  const [look, setLook] = useState(true);
  const [sending, setSending] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);

  const m = missing.data;
  if (!m)
    return missing.error ? (
      <Banner tone="error" action={{ label: "Retry", onClick: () => void missing.refetch() }}>
        The products not on the shop background could not be listed: {errorMessage(missing.error)}
      </Banner>
    ) : null;

  const isTicked = (kind: (typeof TICKABLE)[number]["kind"], i: Item) => byHand[i.itemId] ?? kind === "ready";
  const ticked = TICKABLE.flatMap(({ kind }) => m[kind].items.filter((i) => isTicked(kind, i)).map((i) => i.itemId));
  const total = [...TICKABLE, ...NAMED].reduce((n, { kind }) => n + m[kind].total, 0);
  const canSend = TICKABLE.some(({ kind }) => m[kind].total > 0);
  const named = NAMED.filter(({ kind }) => m[kind].total > 0);

  const send = async () => {
    const groups = Array.from({ length: Math.ceil(ticked.length / GROUP_SIZE) }, (_, i) =>
      ticked.slice(i * GROUP_SIZE, (i + 1) * GROUP_SIZE),
    );
    const result: Sent = { queued: 0, alreadyQueued: 0, skipped: [], failed: [] };
    setSent(null);
    for (const [i, productIds] of groups.entries()) {
      setSending(groups.length > 1 ? `Sending group ${i + 1} of ${groups.length}…` : "Sending…");
      try {
        const r = await api<Omit<Sent, "failed">>("/admin/photo-batches", {
          method: "POST",
          body: JSON.stringify({ productIds, scope: "main", options: { mode: "product", stickers: true, enlarge, look, clean: false } }),
        });
        result.queued += r.queued;
        result.alreadyQueued += r.alreadyQueued;
        result.skipped.push(...r.skipped);
        // a sent product that comes back turned down must not still be ticked
        setByHand((was) => Object.fromEntries(Object.entries(was).filter(([id]) => !productIds.includes(id))));
      } catch (e) {
        result.failed.push({ products: productIds.length, error: errorMessage(e)! });
      }
    }
    setSending("");
    setSent(result);
    ctx.flash(`${photos(result.queued)} sent to the photo computer${result.failed.length ? ", but not every group was taken" : ""}`);
    onSent();
    void queryClient.invalidateQueries({ queryKey: MISSING_KEY });
  };

  return (
    <Card
      padded
      className="ad-missing"
      title="Older photos"
      action={
        total > 0 && (
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? "Hide them" : "Show them"}
          </Button>
        )
      }
    >
      <p>
        {total > 0 ? (
          <>
            <b>The main photo of {products(total)} is not on the shop background yet.</b>{" "}
            {m.ready.total > 0 && `${m.ready.total} can go to the photo computer now.`}
          </>
        ) : m.inProgress > 0 ? (
          "Every other main photo is on the shop background."
        ) : (
          "Every main photo is on the shop background."
        )}
        {m.inProgress > 0 &&
          ` ${m.inProgress} more ${m.inProgress === 1 ? "has" : "have"} a photo waiting, being worked on or ready to check.`}
      </p>
      {sent && <SentResult sent={sent} />}
      {open && total > 0 && (
        <>
          {canSend && (
            <>
              <p className="ad-muted ad-sm">
                The photo computer cuts the product out of its real photo and takes off our price stickers; nothing is drawn. Only the main
                photo is done. No product changes until you check its new photo here and press <b>Use this photo</b>. The old photo is kept:
                to bring it back, open the product in Products and, in its Photos, show it again from <b>Hidden photos</b>.
              </p>
              <div className="ad-missing__options">
                <CheckboxField
                  label="Make the picture sharper and bigger"
                  description="Best quality, takes longer"
                  checked={enlarge}
                  disabled={!!sending}
                  onChange={(e) => setEnlarge(e.target.checked)}
                />
                <CheckboxField
                  label="Brighter, livelier colours"
                  checked={look}
                  disabled={!!sending}
                  onChange={(e) => setLook(e.target.checked)}
                />
              </div>
              <div className="ad-missing__send">
                <Button loading={!!sending} disabled={!ticked.length} onClick={() => void send()}>
                  {sending || `Send ${products(ticked.length)} to the photo computer`}
                </Button>
                {ticked.length > GROUP_SIZE && !sending && <span className="ad-muted ad-sm">They go in groups of {GROUP_SIZE}.</span>}
              </div>
            </>
          )}
          {TICKABLE.filter(({ kind }) => m[kind].total > 0).map(({ kind, title, note }) => {
            const { total: all, items } = m[kind];
            return (
              <div key={kind} className="ad-missing__group">
                <div className="ad-label">
                  {title} · {all}
                </div>
                {note && <p className="ad-muted ad-sm">{note}</p>}
                {items.length < all && (
                  <p className="ad-muted ad-sm">
                    The first {items.length} of {all} are shown. The next ones appear once these are sent.
                  </p>
                )}
                <div className="ad-missing__list">
                  <DataTable
                    label={title}
                    columns={COLUMNS}
                    rows={items}
                    rowKey={(i) => i.itemId}
                    minWidth={0}
                    selection={new Set(items.filter((i) => isTicked(kind, i)).map((i) => i.itemId))}
                    onSelectionChange={(on) =>
                      setByHand((was) => ({ ...was, ...Object.fromEntries(items.map((i) => [i.itemId, on.has(i.itemId)])) }))
                    }
                    empty=""
                  />
                </div>
              </div>
            );
          })}
          {named.map(({ kind, reason }) => (
            <details key={kind} className="ad-photoq__skipped">
              <summary>
                {products(m[kind].total)} left out: {reason}
              </summary>
              <ul>
                {m[kind].items.map((i) => (
                  <li key={i.itemId}>{i.name}</li>
                ))}
                {m[kind].items.length < m[kind].total && <li>and {m[kind].total - m[kind].items.length} more</li>}
              </ul>
            </details>
          ))}
        </>
      )}
    </Card>
  );
}

/** What became of the groups that were sent, until the next send. */
function SentResult({ sent }: { sent: Sent }) {
  return (
    <div role="status" className="ad-missing__sent">
      <p>
        <b>{photos(sent.queued)} sent to the photo computer.</b>
        {sent.alreadyQueued > 0 && ` ${photos(sent.alreadyQueued)} already waiting.`}
      </p>
      {sent.failed.map((f, i) => (
        <Banner key={i} tone="error">
          A group of {products(f.products)} was not sent: {f.error} They are still ticked below, so you can send them again.
        </Banner>
      ))}
      <SkippedProducts skipped={sent.skipped} />
    </div>
  );
}
