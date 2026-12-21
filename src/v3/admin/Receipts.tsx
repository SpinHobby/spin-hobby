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
  paperDay,
  paperMoney,
  PROBLEMS,
  RECEIPTS,
  RECEIPTS_KEY,
  type FolderLook,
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
  { key: "file_problem", label: "File problem" },
  { key: "excluded", label: "Not counted" },
];
/** The page looks in the folder by itself when nobody did for this long. */
const LOOK_EVERY_MS = 10 * 60_000;

/**
 * Admin > Audit > Receipts: take in the shop's receipts from its Google Drive folder, check what was read from them, and hand the year to the accountant. `canEdit` is off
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
  const [dialog, setDialog] = useState<"export" | "gst" | "reader" | "drive" | null>(null);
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
  /** New receipts have no date yet, so no year would show them. */
  const showNew = () => {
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
  const empty = setup.drive.files === 0;
  const when = year === "all" ? "all years" : year === "undated" ? "no date yet" : year;
  const waiting = list?.reading ?? 0;

  return (
    <>
      <Banner>
        This page prepares the records for your tax return. It does not file the return, and it is not tax advice. An accountant should
        check it before you file.
      </Banner>

      <Folder setup={setup} canEdit={canEdit} isOwner={isOwner} onNew={showNew} onConnect={() => setDialog("drive")} />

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
                {canEdit ? "Put them in the Google Drive folder, then look for new receipts." : "The shop has not added any yet."}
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
        {setup.drive.files} files known. The originals stay in your Google Drive; the app can only read them, never change or delete them.
        Do not delete them there. Keep the paper too: the CRA can ask for records up to 6 years after the end of the tax year.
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
      {dialog === "drive" && <DriveDialog account={setup.drive.account} onClose={() => setDialog(null)} />}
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

// ---------------------------------------------------------------- the Google Drive folder

/** Where the receipts come from: the shop's private Google Drive folder. The page looks in it when it opens, and when asked. */
function Folder({
  setup: { drive, maxBytes },
  canEdit,
  isOwner,
  onNew,
  onConnect,
}: {
  setup: ReceiptSetup;
  canEdit: boolean;
  isOwner: boolean;
  onNew: () => void;
  onConnect: () => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FolderLook | null>(null);
  /** The look the page starts by itself does not touch the filters; it offers to show what is new. */
  const [offer, setOffer] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  /** One request takes in files for about 20 seconds; a first big folder needs several. */
  const look = async (asked: boolean) => {
    setBusy(true);
    setOffer(!asked);
    setError(null);
    setResult(null);
    const added: FolderLook["added"] = [];
    try {
      let last = Infinity;
      for (let more = true; more && alive.current;) {
        const now = await api<FolderLook>(`${RECEIPTS}/look`, { method: "POST" });
        if (asked && !added.length && now.added.length) onNew();
        added.push(...now.added);
        setResult({ ...now, added: [...added] });
        // when a round gets no further, asking again would not help
        more = now.left > 0 && (now.added.length > 0 || now.left < last);
        last = now.left;
        await queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const old = !drive.checkedAt || Date.now() - Date.parse(drive.checkedAt) > LOOK_EVERY_MS;
  const started = useRef(false);
  useEffect(() => {
    if (!canEdit || !drive.connected || !old || started.current) return;
    started.current = true;
    void look(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, [canEdit, drive.connected, old]);

  if (!drive.connected)
    return (
      <Banner tone="error" action={isOwner ? { label: "How to connect it", onClick: onConnect } : undefined}>
        {drive.account.badKey
          ? "The key in GOOGLE_SERVICE_ACCOUNT_JSON on Render can't be read. Put the whole JSON file there."
          : "The Google Drive folder for receipts is not connected yet."}
        {!isOwner && " The owner can connect it."}
      </Banner>
    );
  if (!canEdit) return null;
  return (
    <Card padded>
      <div className="ad-rcpt__folder">
        <div>
          <b>Put your receipts in the Google Drive folder</b>
          <p className="ad-muted ad-sm" style={{ margin: "4px 0 0" }}>
            Photos, scans, e-Transfer screenshots and PDFs, as many as you like, up to {Math.round(maxBytes / 1024 / 1024)} MB each. Folders
            inside it are fine.{" "}
            {drive.checkedAt &&
              `Last looked: ${new Date(drive.checkedAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}`}
          </p>
        </div>
        <span className="ad-rcpt__tools">
          <a className="ui-link" href={drive.folderUrl!} target="_blank" rel="noreferrer">
            Open the folder ↗
          </a>
          <Button size="sm" onClick={() => look(true)} loading={busy}>
            Look for new receipts
          </Button>
        </span>
      </div>
      {error && (
        <Banner tone="error" action={isOwner ? { label: "How to connect it", onClick: onConnect } : undefined}>
          {error}
        </Banner>
      )}
      {result && (
        <LookResult result={result} busy={busy} onClear={() => setResult(null)} onShow={offer && result.added.length ? onNew : undefined} />
      )}
    </Card>
  );
}

function LookResult({
  result: { added, copies, refused, left },
  busy,
  onClear,
  onShow,
}: {
  result: FolderLook;
  busy: boolean;
  onClear: () => void;
  onShow?: () => void;
}) {
  return (
    <div className="ad-sm" role="status">
      <b>{added.length ? `${added.length} new ${added.length === 1 ? "receipt" : "receipts"} added.` : "No new receipts."}</b>{" "}
      {left > 0 && (busy ? `${left} more to go. Keep this page open.` : `${left} could not be added yet. Look again.`)}
      {copies.length > 0 && (
        <p style={{ margin: "6px 0 0" }}>
          Copies of receipts already here, not added again: {copies.map((c) => `${c.name} (${c.label})`).join(", ")}
        </p>
      )}
      {refused.length > 0 && (
        <>
          <p style={{ margin: "6px 0 0" }}>Not added:</p>
          <ul className="ad-rcpt__failed">
            {refused.map((f, i) => (
              <li key={i}>
                <b>{f.name}</b>: {f.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      <span className="ad-rcpt__links">
        {onShow && <LinkButton onClick={onShow}>Show the new receipts</LinkButton>}
        {!busy && <LinkButton onClick={onClear}>Hide this</LinkButton>}
      </span>
    </div>
  );
}

/** What the owner does once, outside this app. Every step is free. With a Google account already there (Documents uses it), less is needed. */
function DriveDialog({ account, onClose }: { account: ReceiptSetup["drive"]["account"]; onClose: () => void }) {
  const folder = (
    <li>
      In <b>Google Drive</b>, make a folder for the receipts. Under Share, keep General access on <b>Restricted</b>, never "Anyone with the
      link".
    </li>
  );
  const staff = <li>Staff who add receipts need the folder too: share it with their own Google account as Editor.</li>;
  const folderId = (
    <>
      <code className="ad-rcpt__code">RECEIPTS_DRIVE_FOLDER_ID</code>
      with the address of the folder (press "Copy link" in Google Drive).
    </>
  );
  const save = <li>Save. The server starts again. Then open this page again.</li>;
  return (
    <Dialog title="Connect Google Drive" onClose={onClose}>
      <p style={{ margin: 0 }}>
        You do this once, and it is free. Do not add a payment card if Google offers it; it is not needed.
        {account.email && " The shop already has a Google account of its own, so only these steps are left:"}
      </p>
      {account.email ? (
        <ol className="ad-rcpt__steps">
          {folder}
          <li>
            Share the folder with this address as <b>Viewer</b>. The shop can then read the receipts, but never change or delete them.
            <code className="ad-rcpt__code">{account.email}</code>
          </li>
          {staff}
          <li>
            In <b>Render</b>, open the shop's server, then Environment, and add {folderId}
          </li>
          {save}
          <li>
            Still not working? Open <b>console.cloud.google.com</b> and check that the <b>Google Drive API</b> is turned on.
          </li>
        </ol>
      ) : (
        <ol className="ad-rcpt__steps">
          {folder}
          <li>
            Open <b>console.cloud.google.com</b>, make a project, and turn on the <b>Google Drive API</b>.
          </li>
          <li>
            Under IAM & Admin, open <b>Service accounts</b> and create one. It needs no roles. Copy its email address.
          </li>
          <li>
            Share the folder with that email address as <b>Viewer</b>. The shop can then read the receipts, but never change or delete them.
          </li>
          {staff}
          <li>
            In the service account, open <b>Keys</b> and create a new key of type <b>JSON</b>. A file downloads. It is a secret: do not send
            it to anyone, and do not paste it in a chat.
          </li>
          <li>
            In <b>Render</b>, open the shop's server, then Environment, and add
            <code className="ad-rcpt__code">GOOGLE_SERVICE_ACCOUNT_JSON</code>
            with everything in the JSON file, and {folderId}
          </li>
          {save}
        </ol>
      )}
    </Dialog>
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
