import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  ProgressBar,
  SectionLabel,
  Skeleton,
  Stats,
  StatusBadge,
  TextareaField,
  TextField,
  type Column,
} from "../../components";
import { api, apiFile } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import {
  BROADCASTS_KEY,
  limitLine,
  MAX_BODY,
  MAX_PRODUCTS,
  MAX_SUBJECT,
  people,
  progressLine,
  STATUS_BADGE,
  type Broadcast,
  type BroadcastOverview,
} from "./broadcastData";
import { ProductPicker, type PickedProduct } from "./ProductPicker";
import { shopDay, shopWhen } from "./shopTime";

/** While one is going out, its numbers are read again this often. */
const POLL_MS = 15_000;

const COLUMNS: Column<Broadcast>[] = [
  {
    key: "subject",
    header: "Email",
    width: "minmax(200px, 1fr)",
    render: (b) => (
      <div>
        <strong>{b.subject}</strong>
        <div className="ad-muted">{progressLine(b)}</div>
      </div>
    ),
  },
  {
    key: "status",
    header: "Status",
    width: "96px",
    render: (b) => <StatusBadge tone={STATUS_BADGE[b.status].tone}>{STATUS_BADGE[b.status].label}</StatusBadge>,
  },
];

/**
 * Admin > Send news (owner only): an email to everyone on the confirmed email list. Write it, read it as it will arrive, send yourself
 * a test, then confirm the number of people. The server sends it bit by bit within the email limits and keeps who was sent what.
 * Server: src/modules/broadcasts, docs/EMAIL.md ("Send news").
 */
export function BroadcastsScreen({ flash }: { flash: (m: string) => void }) {
  const [openId, setOpenId] = useState<string | "new" | null>(null);
  const overview = useQuery({
    queryKey: BROADCASTS_KEY,
    queryFn: () => api<BroadcastOverview>("/admin/broadcasts"),
    refetchInterval: (q) => (q.state.data?.broadcasts.some((b) => b.status === "sending") ? POLL_MS : false),
  });
  const data = overview.data;
  const open = data?.broadcasts.find((b) => b.id === openId) ?? null;

  return (
    <div className="ad-stack">
      {data?.off && (
        <Banner tone="info">
          Sending is switched off on this server ({data.off}). You can write and preview an email here, but no test and no email to the list
          goes out.
        </Banner>
      )}
      {overview.error && (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void overview.refetch() }}>
          {errorMessage(overview.error)}
        </Banner>
      )}
      <p className="ad-muted">
        An email to everyone who joined and confirmed the email list. Each one carries an unsubscribe link and the shop's mailing address.
        {data && ` ${data.recipients === 1 ? "1 person gets" : `${people(data.recipients)} get`} it now.`}
        {!!data?.stopped &&
          ` ${people(data.stopped)} on the list once pressed a stop link in one of the shop's emails, so they are left out.`}
      </p>
      <Card
        title="News emails"
        action={
          <Button variant="primary" onClick={() => setOpenId("new")} disabled={!data}>
            Write an email
          </Button>
        }
      >
        <DataTable
          label="News emails"
          columns={COLUMNS}
          rows={data?.broadcasts ?? []}
          rowKey={(b) => b.id}
          onRowClick={(b) => setOpenId(b.id)}
          loading={overview.isPending}
          minWidth={320}
          empty={
            <EmptyState title="No news emails yet">
              Write one: nothing goes out until you have sent yourself a test and confirmed.
            </EmptyState>
          }
        />
      </Card>
      {data &&
        (openId === "new" || open?.status === "draft" ? (
          <DraftDrawer overview={data} saved={open} onSaved={setOpenId} onClose={() => setOpenId(null)} flash={flash} />
        ) : (
          open && <ReportDrawer key={open.id} overview={data} broadcast={open} onClose={() => setOpenId(null)} flash={flash} />
        ))}
    </div>
  );
}

/** Reads the list again after a change, and puts the changed email in it at once so the open drawer never shows the old one. */
function useApply() {
  const queryClient = useQueryClient();
  return (changed: Broadcast) => {
    queryClient.setQueryData<BroadcastOverview>(
      BROADCASTS_KEY,
      (old) => old && { ...old, broadcasts: [changed, ...old.broadcasts.filter((b) => b.id !== changed.id)] },
    );
    return queryClient.invalidateQueries({ queryKey: BROADCASTS_KEY });
  };
}

/** Asks for the yes, with the number of people read from the server when the button was pressed, and sends that number along with it. */
function useSend(broadcast: Broadcast | null, flash: (m: string) => void) {
  const queryClient = useQueryClient();
  const apply = useApply();
  const [asking, setAsking] = useState<{ count: number; roomNow: number | null } | null>(null);
  const ask = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ queryKey: BROADCASTS_KEY, queryFn: () => api<BroadcastOverview>("/admin/broadcasts"), staleTime: 0 }),
    onSuccess: (now) => {
      const count = broadcast?.status === "draft" ? now.recipients : (now.broadcasts.find((b) => b.id === broadcast?.id)?.remaining ?? 0);
      setAsking({ count, roomNow: now.roomNow });
    },
  });
  const send = useMutation({
    mutationFn: (recipients: number) =>
      api<{ broadcast: Broadcast }>(`/admin/broadcasts/${broadcast?.id}/send`, { method: "POST", body: JSON.stringify({ recipients }) }),
    onSuccess: ({ broadcast: started }) => {
      flash("Sending starts within a minute");
      return apply(started);
    },
    onSettled: () => setAsking(null),
  });
  const limit = asking && limitLine(asking.count, asking.roomNow);
  const dialog = asking && broadcast && (
    <ConfirmDialog
      title={`Send to ${people(asking.count)}?`}
      message={
        <div className="ad-stack">
          <p>
            <b>{broadcast.subject}</b> goes to {people(asking.count)} by email. An email that has gone out cannot be taken back.
          </p>
          {limit && <p>{limit}</p>}
        </div>
      }
      confirmLabel={`Send to ${people(asking.count)}`}
      busy={send.isPending}
      onConfirm={() => send.mutate(asking.count)}
      onCancel={() => setAsking(null)}
    />
  );
  return { ask: () => ask.mutate(), asking: ask.isPending, error: ask.error ?? send.error, dialog };
}

function DraftDrawer({
  overview,
  saved,
  onSaved,
  onClose,
  flash,
}: {
  overview: BroadcastOverview;
  saved: Broadcast | null;
  onSaved: (id: string) => void;
  onClose: () => void;
  flash: (m: string) => void;
}) {
  const queryClient = useQueryClient();
  const apply = useApply();
  const [subject, setSubject] = useState(saved?.subject ?? "");
  const [body, setBody] = useState(saved?.body ?? "");
  const [picked, setPicked] = useState<PickedProduct[]>(() => (saved?.productIds ?? []).map((id) => ({ id, name: id, priceCents: 0 })));
  const [asking, setAsking] = useState<"discard" | "delete" | null>(null);
  const ids = picked.map((p) => p.id);

  // a saved draft's products come as ids; a sold-out or hidden one the shop no longer lists keeps its id as its name
  const [savedIds] = useState(ids);
  const names = useQuery({
    queryKey: ["products", "ids", savedIds],
    queryFn: () => api<{ items: PickedProduct[] }>(`/products?ids=${encodeURIComponent(savedIds.join(","))}&limit=60`),
    enabled: savedIds.length > 0,
  });
  useEffect(() => {
    const byId = new Map(names.data?.items.map((p) => [p.id, p]));
    if (byId.size) setPicked((now) => now.map((p) => byId.get(p.id) ?? p));
  }, [names.data]);

  const dirty =
    subject.trim() !== (saved?.subject ?? "") || body.trim() !== (saved?.body ?? "") || ids.join() !== (saved?.productIds ?? []).join();
  const save = useMutation({
    mutationFn: (draft: Pick<Broadcast, "subject" | "body" | "productIds">) =>
      api<{ broadcast: Broadcast }>(saved ? `/admin/broadcasts/${saved.id}` : "/admin/broadcasts", {
        method: saved ? "PUT" : "POST",
        body: JSON.stringify(draft),
      }),
    onSuccess: ({ broadcast }, draft) => {
      // shown as the server keeps it, so what is on screen is what is saved; words typed while it was saving stay, still to be saved
      setSubject((now) => (now === draft.subject ? broadcast.subject : now));
      setBody((now) => (now === draft.body ? broadcast.body : now));
      // in the list before it is opened by its id, or the drawer would close for a moment and lose what is typed
      const refreshed = apply(broadcast);
      onSaved(broadcast.id);
      return refreshed;
    },
  });
  const test = useMutation({
    mutationFn: () => api<{ broadcast: Broadcast }>(`/admin/broadcasts/${saved?.id}/test`, { method: "POST" }),
    onSuccess: ({ broadcast }) => {
      flash("Test sent to you: read it before you send it to the list");
      return apply(broadcast);
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/admin/broadcasts/${saved?.id}`, { method: "DELETE" }),
    onSuccess: () => {
      onClose();
      flash("Draft deleted");
      return queryClient.invalidateQueries({ queryKey: BROADCASTS_KEY });
    },
    onSettled: () => setAsking(null),
  });
  const send = useSend(saved, flash);
  const busy = save.isPending || test.isPending || remove.isPending || send.asking;
  const error = save.error ?? test.error ?? remove.error ?? send.error;
  const tooMany = picked.length > MAX_PRODUCTS;
  const ready = !!subject.trim() && !!body.trim() && !tooMany;

  /** Only the next step is the main button: save, then test, then send. */
  const steps =
    dirty || !saved ? (
      <Button
        variant="primary"
        onClick={() => save.mutate({ subject, body, productIds: ids })}
        loading={save.isPending}
        disabled={busy || !ready || !dirty}
      >
        Save draft
      </Button>
    ) : (
      <>
        <Button
          variant={saved.testedAt ? "ghost" : "primary"}
          onClick={() => test.mutate()}
          loading={test.isPending}
          disabled={busy || !!overview.off}
        >
          {saved.testedAt ? "Test again" : "Send me a test"}
        </Button>
        {saved.testedAt && (
          <Button variant="primary" onClick={send.ask} loading={send.asking} disabled={busy || !!overview.off || !overview.recipients}>
            Send…
          </Button>
        )}
      </>
    );

  return (
    <Drawer
      title={saved ? "Draft" : "New email"}
      size="lg"
      onClose={() => (dirty ? setAsking("discard") : onClose())}
      footerSpread
      footer={
        <>
          <div className="ad-row-gap">
            {saved && (
              <Button variant="danger" onClick={() => setAsking("delete")} disabled={busy}>
                Delete
              </Button>
            )}
          </div>
          <div className="ad-row-gap">{steps}</div>
        </>
      }
    >
      <div className="ad-stack">
        {error && <Banner tone="error">{errorMessage(error)}</Banner>}
        {overview.off && <Banner tone="info">Sending is switched off on this server ({overview.off}).</Banner>}
        <TextField
          label="Subject"
          value={subject}
          maxLength={MAX_SUBJECT}
          showCount
          onChange={(e) => setSubject(e.target.value)}
          placeholder="New this week: prize figures and plush"
        />
        <TextareaField
          label="Message"
          value={body}
          rows={8}
          maxLength={MAX_BODY}
          showCount
          onChange={(e) => setBody(e.target.value)}
          placeholder="Plain text. Leave a blank line to start a new paragraph."
        />
        <ProductPicker picked={picked} onChange={setPicked} removeFrom="the email" />
        {tooMany && <Banner tone="error">At most {MAX_PRODUCTS} products in one email: take some out.</Banner>}
        {saved && !dirty ? (
          <EmailPreview broadcast={saved} />
        ) : (
          <p className="ad-muted">Save the draft to see the email as it will arrive. Any change needs a new test before it can be sent.</p>
        )}
        {saved && !dirty && (
          <p className="ad-muted">
            {!saved.testedAt
              ? "Next: send yourself a test and read it. The unsubscribe link in a test unsubscribes nobody."
              : overview.recipients
                ? `Tested ${shopWhen(saved.testedAt)}. Next: send it to the list; you confirm the number of people first.`
                : `Tested ${shopWhen(saved.testedAt)}. Nobody is on the confirmed list yet, so there is no one to send it to.`}
          </p>
        )}
      </div>
      {send.dialog}
      {asking === "discard" && (
        <ConfirmDialog
          title="Close without saving?"
          message="What you changed since the last save is lost."
          confirmLabel="Close without saving"
          cancelLabel="Keep writing"
          danger
          onConfirm={onClose}
          onCancel={() => setAsking(null)}
        />
      )}
      {asking === "delete" && (
        <ConfirmDialog
          title="Delete this draft?"
          message="It has not been sent to the list. This cannot be undone."
          confirmLabel="Delete draft"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onCancel={() => setAsking(null)}
        />
      )}
    </Drawer>
  );
}

/** One that has started: how far it is, Stop and Carry on, and who it went to. */
function ReportDrawer({
  overview,
  broadcast: b,
  onClose,
  flash,
}: {
  overview: BroadcastOverview;
  broadcast: Broadcast;
  onClose: () => void;
  flash: (m: string) => void;
}) {
  const apply = useApply();
  const stop = useMutation({
    mutationFn: () => api<{ broadcast: Broadcast }>(`/admin/broadcasts/${b.id}/stop`, { method: "POST" }),
    onSuccess: ({ broadcast }) => {
      flash("Stopped: nobody else gets it unless you carry on");
      return apply(broadcast);
    },
  });
  const send = useSend(b, flash);
  const download = useMutation({
    mutationFn: async () => {
      const { blob } = await apiFile(
        `/admin/broadcasts/${b.id}/recipients.csv`,
        {},
        { fallbackError: "The list could not be downloaded." },
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `spin-hobby-news-recipients-${shopDay()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    },
  });
  const error = stop.error ?? send.error ?? download.error;
  const total = b.sent + b.skipped + b.failed + b.waiting;
  const done = total - b.waiting;

  return (
    <Drawer
      title={b.subject}
      size="lg"
      onClose={onClose}
      footerSpread
      footer={
        <>
          <Button variant="ghost" onClick={() => download.mutate()} loading={download.isPending}>
            Who got it (CSV)
          </Button>
          {b.status === "sending" && (
            <Button variant="danger" onClick={() => stop.mutate()} loading={stop.isPending}>
              Stop sending
            </Button>
          )}
          {b.status === "stopped" && (
            <Button variant="primary" onClick={send.ask} loading={send.asking} disabled={!!overview.off}>
              Carry on…
            </Button>
          )}
        </>
      }
    >
      <div className="ad-stack">
        {error && <Banner tone="error">{errorMessage(error)}</Banner>}
        {overview.off && b.status !== "sent" && (
          <Banner tone="info">Sending is switched off on this server ({overview.off}), so the people waiting get nothing for now.</Banner>
        )}
        {b.status === "stopped" && (
          <Banner tone="info">
            {b.stopReason ? `It stopped by itself: ${b.stopReason}` : "Stopped. The people waiting get nothing unless you carry on."}
          </Banner>
        )}
        <ProgressBar value={total ? (done / total) * 100 : 100} label={STATUS_BADGE[b.status].label} note={`${done} of ${total}`} />
        <Stats
          items={[
            { label: "Sent", value: b.sent },
            { label: "Waiting", value: b.waiting },
            { label: "Left out", value: b.skipped, note: "off the list by then" },
            { label: "Not sent", value: b.failed, note: "not tried again" },
          ]}
        />
        {b.status === "sending" && (
          <p className="ad-muted">
            It goes out a few at a time. {limitLine(b.waiting, overview.roomNow)} You can close this page: the server carries on.
          </p>
        )}
        {b.finishedAt && <p className="ad-muted">Finished {shopWhen(b.finishedAt)}.</p>}
        <EmailPreview broadcast={b} />
      </div>
      {send.dialog}
    </Drawer>
  );
}

/** The email as the server would send it now, in a frame that runs nothing and opens nothing. */
function EmailPreview({ broadcast: b }: { broadcast: Broadcast }) {
  const preview = useQuery({
    queryKey: [...BROADCASTS_KEY, b.id, "preview", b.subject, b.body, b.productIds],
    queryFn: () => api<{ subject: string; html: string; leftOut: string[] }>(`/admin/broadcasts/${b.id}/preview`),
  });
  const leftOut = preview.data?.leftOut.length ?? 0;
  return (
    <>
      <SectionLabel>The email</SectionLabel>
      {preview.error && <Banner tone="error">{errorMessage(preview.error)}</Banner>}
      {leftOut > 0 && (
        <Banner tone="info">
          {leftOut === 1 ? "1 picked product is" : `${leftOut} picked products are`} left out: sold out or no longer on the shop.
        </Banner>
      )}
      {preview.isPending && <Skeleton height={320} />}
      {preview.data && <iframe className="ad-newsmail" sandbox="" srcDoc={preview.data.html} title="The email as it arrives" />}
    </>
  );
}
