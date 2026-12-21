import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banner,
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  FilterChips,
  LinkButton,
  Pagination,
  ProgressBar,
  RadioGroup,
  SearchInput,
  SelectField,
  Spinner,
  Stats,
  StatusBadge,
  Switch,
  TextField,
  Toolbar,
  type Column,
} from "../../components";
import { api, apiFile } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { dateLabel, money } from "../format";
import { useDebounced } from "./catalog";
import { ReceiptReview, ReceiptStatus } from "./ReceiptReview";
import {
  fileSize,
  paperDay,
  paperMoney,
  PROBLEMS,
  RECEIPTS,
  RECEIPTS_KEY,
  type GstSettings,
  type ReceiptEntry,
  type ReceiptList,
  type ReceiptSetup,
  type ReceiptView,
  type SummaryLine,
} from "./receiptData";

const VIEWS: { key: ReceiptView; label: string }[] = [
  { key: "attention", label: "To check" },
  { key: "all", label: "All" },
  { key: "confirmed", label: "Confirmed" },
  { key: "duplicates", label: "Maybe twice" },
  { key: "gst_number", label: "No GST number" },
  { key: "excluded", label: "Not counted" },
];
// what the API takes; the phone's camera is offered too
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.heic,.heif";

/**
 * Admin > Audit > Receipts: add the shop's receipts, check what was read from them, and hand the year to the accountant. `canEdit` is off
 * for the accountant, who only looks and downloads (the API refuses the rest).
 */
export function Receipts({ isOwner, canEdit, flash }: { isOwner: boolean; canEdit: boolean; flash: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [year, setYear] = useState("all");
  const [view, setView] = useState<ReceiptView>(canEdit ? "attention" : "all");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ id: string; ids: string[] } | null>(null);
  const [dialog, setDialog] = useState<"export" | "gst" | "reader" | null>(null);
  useEffect(() => setPage(1), [year, view, category, q]);

  const setupQuery = useQuery({
    queryKey: [...RECEIPTS_KEY, "setup"],
    queryFn: () => api<ReceiptSetup>(`${RECEIPTS}/setup`),
    refetchInterval: dialog === "reader" ? 3000 : 60_000,
  });
  const setup = setupQuery.data;
  const online = !!setup?.readers.some((r) => r.online);
  const params = new URLSearchParams({ year, view, category, q, offset: String((page - 1) * 100) });
  const listQuery = useQuery({
    queryKey: [...RECEIPTS_KEY, "list", params.toString()],
    queryFn: () => api<ReceiptList>(`${RECEIPTS}?${params}`),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.reading && online ? 5000 : false),
  });
  const list = listQuery.data;
  const uploads = useUploads(() => queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY }));
  const addFiles = (files: File[]) => {
    if (!files.length) return;
    uploads.add(files);
    // new receipts have no date yet, so no year would show them
    setYear("all");
    setView("attention");
    setSearch("");
    setCategory("");
  };

  const labels = useMemo(() => new Map(setup?.categories.map((c) => [c.key, c.label])), [setup]);
  const columns = useMemo<Column<ReceiptEntry>[]>(
    () => [
      { key: "no", header: "No.", width: "76px", render: (r) => <span className="ad-muted">{r.label}</span> },
      { key: "date", header: "Date", width: "112px", render: (r) => paperDay(r.receiptDate) || <Blank /> },
      {
        key: "vendor",
        header: "Paid to",
        width: "minmax(180px, 2fr)",
        render: (r) => (
          <span className="ad-rcpt__who">
            {r.vendor ? <b>{r.vendor}</b> : <span className="ad-muted">{r.file.name}</span>}
            {r.isRefund && <StatusBadge tone="info">Refund</StatusBadge>}
          </span>
        ),
      },
      {
        key: "category",
        header: "Category",
        width: "minmax(150px, 1.4fr)",
        render: (r) => (r.category ? labels.get(r.category) : <Blank />),
      },
      {
        key: "total",
        header: "Total",
        width: "110px",
        align: "right",
        render: (r) => (r.totalCents === null ? <Blank /> : <b>{paperMoney(r.totalCents, r.currency)}</b>),
      },
      {
        key: "gst",
        header: "GST",
        width: "84px",
        align: "right",
        render: (r) => (r.gstCents === null ? <Blank /> : paperMoney(r.gstCents, r.currency)),
      },
      {
        key: "status",
        header: "Status",
        width: "minmax(170px, 1.2fr)",
        render: (r) => (
          <span className="ad-rcpt__status">
            <ReceiptStatus entry={r} />
            {r.status === "to_review" && <small className="ad-muted">{whatNext(r)}</small>}
          </span>
        ),
      },
    ],
    [labels],
  );

  if (setupQuery.isError && !setup)
    return (
      <Banner tone="error" action={{ label: "Try again", onClick: () => setupQuery.refetch() }}>
        {errorMessage(setupQuery.error)}
      </Banner>
    );
  if (!setup) return <Spinner label="Loading receipts" />;

  const s = list?.summary;
  const empty = setup.storage.files === 0;
  const when = year === "all" ? "all years" : year === "undated" ? "no date yet" : year;
  const waiting = list?.reading ?? 0;

  return (
    <>
      <Banner>
        This page prepares the records for your tax return. It does not file the return, and it is not tax advice. An accountant should
        check it before you file.
      </Banner>

      {canEdit && <AddFiles onFiles={addFiles} maxBytes={setup.maxBytes} />}
      <UploadProgress uploads={uploads} onOpen={(id) => setOpen({ id, ids: [] })} />

      {waiting > 0 && !online && canEdit && (
        <Banner action={isOwner ? { label: "Reading", onClick: () => setDialog("reader") } : undefined}>
          {waiting} {waiting === 1 ? "receipt waits" : "receipts wait"} to be read by the shop's computer, but no computer is on. You can
          type the values yourself, or start the free reader on the shop's computer.
        </Banner>
      )}
      {waiting > 0 && online && (
        <Banner>
          The shop's computer is reading. {waiting} {waiting === 1 ? "receipt is" : "receipts are"} left; the list fills in by itself.
        </Banner>
      )}

      <Toolbar>
        <SelectField
          label="Year"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          options={[
            { value: "all", label: "All years" },
            ...setup.years.map((y) => ({ value: String(y), label: String(y) })),
            ...(list?.undated ? [{ value: "undated", label: `No date yet (${list.undated})` }] : []),
          ]}
        />
        <span className="ad-rcpt__tools">
          {isOwner && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setDialog("reader")}>
                Reading {online ? "· on" : "· off"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDialog("gst")}>
                GST settings
              </Button>
            </>
          )}
          <Button size="sm" onClick={() => setDialog("export")} disabled={empty}>
            For the accountant
          </Button>
        </span>
      </Toolbar>

      <Stats
        items={[
          {
            label: `Costs · ${when}`,
            value: s ? money(s.costsCents) : "…",
            note: s ? `${s.confirmed} confirmed; the others are not counted yet` : undefined,
          },
          { label: "GST to claim back", value: s ? money(s.gstBackCents) : "…", note: gstNote(setup.gst) },
          ...(s?.equipmentCents ? [{ label: "Equipment", value: money(s.equipmentCents), note: "Claimed over several years" }] : []),
          ...(s?.incomeCents ? [{ label: "Money in", value: money(s.incomeCents), note: "Only what came from receipts" }] : []),
          {
            label: "To check",
            value: s ? s.toReview : "…",
            note: list?.undated && year !== "all" && year !== "undated" ? `and ${list.undated} with no date yet` : undefined,
            onClick: () => setView("attention"),
          },
        ]}
      />

      <Card>
        <div className="ad-rcpt__filters">
          <FilterChips label="Show" value={view} onChange={setView} options={VIEWS.map((v) => ({ ...v, count: list?.counts[v.key] }))} />
          <Toolbar>
            <SearchInput label="Search receipts" placeholder="Search name, amount, number…" value={search} onChange={setSearch} shortcut />
            <SelectField
              label="Category"
              placeholder="All categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={setup.categories.map((c) => ({ value: c.key, label: c.label }))}
            />
          </Toolbar>
        </div>
        {listQuery.isError && (
          <Banner tone="error" action={{ label: "Try again", onClick: () => listQuery.refetch() }}>
            {errorMessage(listQuery.error)}
          </Banner>
        )}
        <DataTable
          label="Receipts"
          columns={columns}
          rows={list?.receipts ?? []}
          rowKey={(r) => r.id}
          loading={listQuery.isPending}
          minWidth={900}
          onRowClick={(r) => setOpen({ id: r.id, ids: list?.ids ?? [] })}
          empty={
            empty ? (
              <EmptyState title="No receipts yet">
                {canEdit ? "Add photos, scans, e-Transfer screenshots or PDFs above." : "The shop has not added any yet."}
              </EmptyState>
            ) : view === "attention" ? (
              <EmptyState title="Nothing to check">Everything here is confirmed or set aside.</EmptyState>
            ) : (
              <EmptyState>No receipts match.</EmptyState>
            )
          }
        />
        {list && list.total > list.pageSize && (
          <Pagination page={page} pageSize={list.pageSize} total={list.total} onPage={setPage} label="receipts" />
        )}
      </Card>

      {s && s.lines.length > 0 && <TaxLines lines={s.lines} when={when} />}
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        {setup.storage.files} files kept, {fileSize(setup.storage.bytes)} in all, in private storage. The app never deletes or changes an
        original. Keep the paper too: the CRA can ask for records up to 6 years after the end of the tax year.
      </p>

      {open && (
        <ReceiptReview
          id={open.id}
          ids={open.ids}
          setup={setup}
          canEdit={canEdit}
          flash={flash}
          onOpen={(id) => setOpen((o) => ({ id, ids: o?.ids ?? [] }))}
          onClose={() => {
            setOpen(null);
            queryClient.invalidateQueries({ queryKey: [...RECEIPTS_KEY, "setup"] });
          }}
        />
      )}
      {dialog === "export" && (
        <ExportDialog years={setup.years} year={year} onClose={() => setDialog(null)} flash={flash} canEdit={canEdit} />
      )}
      {dialog === "gst" && <GstDialog gst={setup.gst} onClose={() => setDialog(null)} flash={flash} />}
      {dialog === "reader" && <ReaderDialog setup={setup} onClose={() => setDialog(null)} flash={flash} />}
    </>
  );
}

const Blank = () => <span className="ad-rcpt__blank">empty</span>;

function whatNext(r: ReceiptEntry) {
  if (r.readStatus === "reading") return "being read now";
  if (r.readStatus === "waiting") return "waits to be read";
  if (!r.missing.length) return "ready to confirm";
  if (r.missing.length > 3) return r.readStatus === "failed" ? "not readable, please type" : "please fill in";
  return `no ${r.missing.map((m) => PROBLEMS[m]).join(", ")}`;
}

const gstNote = (gst: GstSettings) =>
  !gst.registered
    ? "Not registered for GST"
    : gst.method === "quick"
      ? "Quick method: only on equipment"
      : gst.from
        ? `From ${paperDay(gst.from)}`
        : "Regular method";

/** The sums by line of form T2125. */
function TaxLines({ lines, when }: { lines: SummaryLine[]; when: string }) {
  const columns: Column<SummaryLine>[] = [
    { key: "line", header: "Line", width: "70px", render: (l) => l.line },
    {
      key: "label",
      header: "Name on the form (T2125)",
      width: "minmax(220px, 3fr)",
      render: (l) => (l.claimPercent < 100 ? `${l.label} (${l.claimPercent}% counted)` : l.label),
    },
    { key: "count", header: "Receipts", width: "90px", align: "right", render: (l) => l.count },
    { key: "paid", header: "Paid", width: "110px", align: "right", render: (l) => money(l.totalCents) },
    { key: "gst", header: "GST", width: "100px", align: "right", render: (l) => money(l.gstCents) },
    { key: "amount", header: "For the return", width: "120px", align: "right", render: (l) => <b>{money(l.amountCents)}</b> },
  ];
  return (
    <Card title={`Confirmed receipts by line of the tax form · ${when}`}>
      <DataTable label="By line of the tax form" columns={columns} rows={lines} rowKey={(l) => l.key} minWidth={680} empty={null} />
    </Card>
  );
}

// ---------------------------------------------------------------- adding files

function AddFiles({ onFiles, maxBytes }: { onFiles: (files: File[]) => void; maxBytes: number }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`ad-rcpt__drop ${over ? "is-over" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      }}
    >
      <b>Drop your receipts here</b>
      <span className="ad-muted ad-sm">
        Photos, scans, e-Transfer screenshots and PDFs, as many as you like. Up to {Math.round(maxBytes / 1024 / 1024)} MB each.
      </span>
      <Button onClick={() => input.current?.click()}>Choose files</Button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        aria-label="Receipt files"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

interface Upload {
  key: number;
  file: File;
  state: "waiting" | "sending" | "added" | "known" | "failed";
  /** Why it failed. */
  error?: string;
  receipt?: { id: string; label: string };
}

/** Sends files one after the other, so hundreds at once don't flood the small server. One that fails does not stop the others. */
function useUploads(onAdded: () => void) {
  const [items, setItems] = useState<Upload[]>([]);
  const queue = useRef<Upload[]>([]);
  const running = useRef(false);
  const added = useRef(onAdded);
  added.current = onAdded;
  const nextKey = useRef(1);
  const mark = (key: number, change: Partial<Upload>) => setItems((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u)));

  const pump = async () => {
    if (running.current) return;
    running.current = true;
    let sinceRefresh = 0;
    for (let u = queue.current.shift(); u; u = queue.current.shift()) {
      mark(u.key, { state: "sending", error: undefined });
      const body = new FormData();
      body.append("fileName", u.file.name);
      body.append("file", u.file);
      try {
        const res = await api<{ duplicate: boolean; receipt: { id: string; label: string } }>(RECEIPTS, { method: "POST", body });
        mark(u.key, { state: res.duplicate ? "known" : "added", receipt: res.receipt });
      } catch (e) {
        mark(u.key, { state: "failed", error: errorMessage(e) ?? undefined });
      }
      // the list grows while a big batch goes up, without asking for it after every single file
      if (++sinceRefresh >= 10 || !queue.current.length) {
        sinceRefresh = 0;
        added.current();
      }
    }
    running.current = false;
  };
  const start = (more: Upload[]) => {
    queue.current.push(...more);
    void pump();
  };
  const busy = items.some((u) => u.state === "waiting" || u.state === "sending");
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  return {
    items,
    busy,
    add: (files: File[]) => {
      const more = files.map<Upload>((file) => ({ key: nextKey.current++, file, state: "waiting" }));
      setItems((all) => [...(running.current ? all : []), ...more]);
      start(more);
    },
    retry: () => {
      const failed = items.filter((u) => u.state === "failed");
      failed.forEach((u) => mark(u.key, { state: "waiting", error: undefined }));
      start(failed);
    },
    clear: () => setItems([]),
  };
}

function UploadProgress({ uploads, onOpen }: { uploads: ReturnType<typeof useUploads>; onOpen: (id: string) => void }) {
  const { items, busy } = uploads;
  if (!items.length) return null;
  const count = (state: Upload["state"]) => items.filter((u) => u.state === state).length;
  const done = items.length - count("waiting") - count("sending");
  const failed = items.filter((u) => u.state === "failed");
  const known = items.filter((u) => u.state === "known");
  return (
    <Card padded>
      <ProgressBar
        value={(done / items.length) * 100}
        tone={failed.length ? "warn" : busy ? "primary" : "good"}
        label={busy ? "Adding your files. Keep this page open." : `${count("added")} added`}
        note={`${done} of ${items.length}`}
      />
      {known.length > 0 && (
        <p className="ad-sm" style={{ margin: 0 }}>
          Already here, not added again:{" "}
          {known.map((u, i) => (
            <span key={u.key}>
              {i > 0 && ", "}
              {u.file.name} (<LinkButton onClick={() => onOpen(u.receipt!.id)}>{u.receipt!.label}</LinkButton>)
            </span>
          ))}
        </p>
      )}
      {failed.length > 0 && (
        <Banner tone="error" action={busy ? undefined : { label: "Try these again", onClick: uploads.retry }}>
          Not added:
          <ul className="ad-rcpt__failed">
            {failed.map((u) => (
              <li key={u.key}>
                <b>{u.file.name}</b>: {u.error}
              </li>
            ))}
          </ul>
        </Banner>
      )}
      {!busy && (
        <div>
          <LinkButton onClick={uploads.clear}>Hide this</LinkButton>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- for the accountant

function ExportDialog({
  years,
  year: from,
  canEdit,
  onClose,
  flash,
}: {
  years: number[];
  year: string;
  canEdit: boolean;
  onClose: () => void;
  flash: (m: string) => void;
}) {
  const [year, setYear] = useState(from === "all" || from === "undated" ? String(years[0] ?? "all") : from);
  const [busy, setBusy] = useState<"zip" | "xlsx" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: [...RECEIPTS_KEY, "list", "export", year],
    queryFn: () => api<ReceiptList>(`${RECEIPTS}?year=${year}`),
  });
  const download = async (kind: "zip" | "xlsx") => {
    setBusy(kind);
    setError(null);
    try {
      const { blob } = await apiFile(
        `${RECEIPTS}/export.${kind}?year=${year}`,
        {},
        { fallbackError: "The file could not be made. Try again.", retryOn401: true },
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Spin Hobby - Receipts ${year}.${kind}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      flash("Downloaded");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const open = data ? data.summary.toReview + (year === "all" ? 0 : data.undated) : 0;
  return (
    <Dialog
      title="For the accountant"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={() => download("xlsx")} loading={busy === "xlsx"} disabled={!!busy}>
            Excel only
          </Button>
          <Button onClick={() => download("zip")} loading={busy === "zip"} disabled={!!busy}>
            Excel and all receipts
          </Button>
        </>
      }
    >
      <SelectField
        label="Year"
        value={year}
        onChange={(e) => setYear(e.target.value)}
        options={[...years.map((y) => ({ value: String(y), label: String(y) })), { value: "all", label: "All years" }]}
      />
      {data && open > 0 && (
        <Banner>
          {open} {open === 1 ? "receipt is" : "receipts are"} not checked yet, or {open === 1 ? "has" : "have"} no date.{" "}
          {open === 1 ? "It is" : "They are"} on a separate sheet and <b>not</b> in the sums.
        </Banner>
      )}
      {error && <Banner tone="error">{error}</Banner>}
      <p style={{ margin: 0 }}>
        <b>Excel and all receipts</b> is one .zip file: an Excel workbook with the sums for each line of form T2125, a list of every
        receipt, and the original files. Unzip it first; then the links in Excel open the receipts.
      </p>
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        It holds private information. Send it only to your accountant.
        {canEdit &&
          " You can also give them a sign-in that can only look: they make an account on the website, then the owner sets it to Accountant in Admin > Accounts."}
      </p>
    </Dialog>
  );
}

// ---------------------------------------------------------------- owner settings

function GstDialog({ gst, onClose, flash }: { gst: GstSettings; onClose: () => void; flash: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(gst);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      await api(`${RECEIPTS}/settings`, { method: "PUT", body: JSON.stringify(draft) });
      await queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
      flash("GST settings saved");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="GST settings"
      onClose={onClose}
      footer={
        <Button onClick={save} loading={busy}>
          Save
        </Button>
      }
    >
      {error && <Banner tone="error">{error}</Banner>}
      <Switch
        label="The shop is registered for GST"
        checked={draft.registered}
        onChange={(registered) => setDraft((d) => ({ ...d, registered }))}
      />
      {draft.registered && (
        <>
          <TextField
            label="Registered since"
            type="date"
            hint="On your letter from the CRA"
            value={draft.from ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value || null }))}
          />
          <RadioGroup
            label="How GST is worked out"
            value={draft.method}
            onChange={(method) => setDraft((d) => ({ ...d, method }))}
            options={[
              { value: "regular", label: "Regular method", description: "GST you paid on costs is claimed back. Most shops use this." },
              {
                value: "quick",
                label: "Quick method",
                description: "Only if you chose it with the CRA (form GST74). GST on ordinary costs is then part of the cost.",
              },
            ]}
          />
        </>
      )}
      <p className="ad-muted ad-sm" style={{ margin: 0 }}>
        Not sure? Ask the accountant. You can change this at any time and every sum is worked out again.
      </p>
    </Dialog>
  );
}

function ReaderDialog({ setup, onClose, flash }: { setup: ReceiptSetup; onClose: () => void; flash: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [pairing, setPairing] = useState<{ code: string; server: string; readers: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the code was used: a new computer is in the list
  const connected = pairing && setup.readers.length > pairing.readers;
  const connect = () =>
    api<{ code: string; server: string }>(`${RECEIPTS}/readers/code`, { method: "POST" })
      .then((r) => setPairing({ ...r, readers: setup.readers.length }))
      .catch((e) => setError(errorMessage(e)));
  const disconnect = (id: string) =>
    api(`${RECEIPTS}/readers/${id}`, { method: "DELETE" })
      .then(() => queryClient.invalidateQueries({ queryKey: [...RECEIPTS_KEY, "setup"] }))
      .then(() => flash("Disconnected"))
      .catch((e) => setError(errorMessage(e)));
  return (
    <Dialog title="Reading receipts" onClose={onClose}>
      <p style={{ margin: 0 }}>
        The shop's own computer can read the receipts for you, for free. The receipts go only from this website to that computer, never to a
        paid or outside service. It must be on, with the reader running, while it reads.
      </p>
      {error && <Banner tone="error">{error}</Banner>}
      {setup.readers.map((r) => (
        <div key={r.id} className="ad-audit__account">
          <span>
            <b>{r.label}</b> {r.online ? <StatusBadge tone="good">On</StatusBadge> : <StatusBadge>Off</StatusBadge>}
            <span className="ad-muted ad-sm"> {r.lastSeenAt ? `last seen ${dateLabel(r.lastSeenAt)}` : "not seen yet"}</span>
          </span>
          <LinkButton danger onClick={() => disconnect(r.id)}>
            Disconnect
          </LinkButton>
        </div>
      ))}
      {connected ? (
        <Banner tone="success">Connected. It starts reading by itself.</Banner>
      ) : pairing ? (
        <ol className="ad-rcpt__steps">
          <li>
            On the shop's computer, open PowerShell in the <code>spin-hobby-server</code> folder and run:
            <code className="ad-rcpt__code">npm.cmd run receipts:read{setup.readers.length > 0 && " -- --connect"}</code>
          </li>
          <li>
            It asks for the server address. Type:
            <code className="ad-rcpt__code">{pairing.server}</code>
          </li>
          <li>
            Then it asks for the code. Type:
            <code className="ad-rcpt__code">{pairing.code}</code>
            <span className="ad-muted ad-sm">It works once, for ten minutes.</span>
          </li>
        </ol>
      ) : (
        <div>
          <Button onClick={connect}>Connect a computer</Button>
        </div>
      )}
      {setup.readers.length > 0 && !pairing && (
        <p className="ad-muted ad-sm" style={{ margin: 0 }}>
          To start it again later, run <code>npm.cmd run receipts:read</code> in the <code>spin-hobby-server</code> folder.
        </p>
      )}
    </Dialog>
  );
}
