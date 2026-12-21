import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Banner,
  Button,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  FilterChips,
  Form,
  FormRow,
  LinkButton,
  SelectField,
  Spinner,
  StatusBadge,
  TextareaField,
  TextField,
} from "../../components";
import { api, apiBlob } from "../../lib/api";
import { errorMessage } from "../../lib/query";
import { money } from "../format";
import {
  ACTIONS,
  centsOf,
  centsText,
  FIELD_NAMES,
  paperDay,
  paperMoney,
  PROBLEMS,
  RECEIPTS,
  RECEIPTS_KEY,
  WARNINGS,
  type ReceiptDetail,
  type ReceiptSetup,
} from "./receiptData";

/** The form's values as typed; only what the person touched is kept, so newer values from the server still show in the other fields. */
type Draft = Partial<Record<Exclude<keyof typeof FIELD_NAMES, "reason">, string | boolean>>;
const MONEY = ["totalCents", "gstCents", "otherTaxCents", "cadTotalCents"];
const SET_ASIDE = ["Private, not for the business", "The same purchase twice", "Not a receipt"];

/**
 * One receipt: the paper on the left, its values on the right. `ids` is the list it was opened from, for "Confirm and next".
 * The accountant (`canEdit` off) sees the same without buttons that change something.
 */
export function ReceiptReview({
  id,
  ids,
  setup,
  canEdit,
  flash,
  onOpen,
  onClose,
}: {
  id: string;
  ids: string[];
  setup: ReceiptSetup;
  canEdit: boolean;
  flash: (m: string) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const key = [...RECEIPTS_KEY, "entry", id];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<{ receipt: ReceiptDetail }>(`${RECEIPTS}/${id}`).then((r) => r.receipt),
    // the computer is reading it now: show its values as soon as they are there
    refetchInterval: (q) =>
      q.state.data?.status === "to_review" && ["waiting", "reading"].includes(q.state.data.readStatus) ? 5000 : false,
  });
  const entry = query.data;
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | "close" | null>(null);
  const [aside, setAside] = useState<string | null>(null);
  useEffect(() => {
    setDraft({});
    setError(null);
    setShowMissing(false);
    setAside(null);
  }, [id]);

  const editable = canEdit && entry?.status === "to_review";
  const saved = (name: string): string | boolean => {
    const v = entry?.[name as keyof ReceiptDetail];
    if (MONEY.includes(name)) return centsText(v as number | null);
    return typeof v === "boolean" ? v : v === null || v === undefined ? "" : String(v);
  };
  const value = (name: keyof Draft) => draft[name] ?? saved(name);
  const text = (name: keyof Draft) => String(value(name));
  const set = (name: keyof Draft, v: string | boolean) => setDraft((d) => ({ ...d, [name]: v }));
  const touched = Object.keys(draft).filter((k) => draft[k] !== saved(k));
  const badAmount = (name: string) => centsOf(text(name)) === undefined;

  const missing = useMemo(() => {
    if (!entry) return [];
    const empty = (n: string) => String(draft[n] ?? saved(n)).trim() === "";
    const currency = String(draft.currency ?? saved("currency"));
    return ["vendor", "receiptDate", "totalCents", "currency", "gstCents", "category"]
      .filter(empty)
      .concat(currency && currency !== "CAD" && empty("cadTotalCents") ? ["cadTotalCents"] : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `saved` only reads `entry`
  }, [entry, draft]);

  const at = ids.indexOf(id);
  const nextId = ids.slice(at + 1).find((x) => x !== id) ?? null;
  const previousId = at > 0 ? ids[at - 1] : null;
  const go = (to: string | "close") => (to === "close" ? onClose() : onOpen(to));
  const leave = (to: string | "close") => (touched.length ? setLeaveTo(to) : go(to));

  /** Runs a change and shows its result; false when it was refused. */
  const run = async (name: string, work: () => Promise<{ receipt: ReceiptDetail }>) => {
    setBusy(name);
    setError(null);
    try {
      const { receipt } = await work();
      queryClient.setQueryData(key, receipt);
      // the other changes do not save what was typed: keep it
      if (["save", "confirm", "exclude"].includes(name)) setDraft({});
      queryClient.invalidateQueries({ queryKey: [...RECEIPTS_KEY, "list"] });
      return receipt;
    } catch (e) {
      setError(errorMessage(e));
      // someone else changed it: get their values, and keep what was typed here
      if ((e as { status?: number }).status === 409) query.refetch();
      return null;
    } finally {
      setBusy(null);
    }
  };
  const post = (action: string, body: object = {}, version = entry!.version) =>
    api<{ receipt: ReceiptDetail }>(`${RECEIPTS}/${id}/${action}`, { method: "POST", body: JSON.stringify({ version, ...body }) });
  const patch = () =>
    api<{ receipt: ReceiptDetail }>(`${RECEIPTS}/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        version: entry!.version,
        ...Object.fromEntries(
          touched.map((k) => {
            const v = draft[k]!;
            if (MONEY.includes(k)) return [k, centsOf(String(v))];
            if (k === "businessPercent") return [k, Number(v)];
            return [k, typeof v === "string" ? v.trim() || null : v];
          }),
        ),
      }),
    });
  const save = async () => {
    if (MONEY.some(badAmount)) {
      setError("Write amounts like 12.50.");
      return false;
    }
    return !touched.length || !!(await run("save", patch));
  };
  const confirm = async () => {
    if (missing.length) {
      setShowMissing(true);
      setError(`Still missing: ${missing.map((m) => PROBLEMS[m]).join(", ")}.`);
      return;
    }
    if (MONEY.some(badAmount)) return setError("Write amounts like 12.50.");
    const done = await run("confirm", async () => {
      const version = touched.length ? (await patch()).receipt.version : entry!.version;
      return post("confirm", {}, version);
    });
    if (!done) return;
    flash(`${done.label} confirmed`);
    if (nextId) onOpen(nextId);
    else onClose();
  };
  const another = async () => {
    if (!(await save())) return;
    setBusy("another");
    try {
      const { receipt } = await api<{ receipt: { id: string; label: string } }>(`${RECEIPTS}/${id}/another`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
      flash(`${receipt.label} added from the same file`);
      onOpen(receipt.id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  /** What the computer saw for a field, when it was not sure enough to fill it in. */
  const seen = (name: string, show: (v: string | number) => string = String) => {
    const read = entry?.reading?.fields[name];
    if (!editable || !read) return null;
    const now = text(name);
    if (read.level === "low") {
      if (now.trim()) return null;
      const choices = read.options ?? (read.value === null ? [] : [read.value]);
      return (
        <p className="ad-rcpt__seen">
          {choices.length > 0 && (
            <>
              Not sure:{" "}
              {choices.map((c) => (
                <button key={c} type="button" className="sh-chip" onClick={() => set(name, MONEY.includes(name) ? centsText(+c) : `${c}`)}>
                  Use {show(c)}
                </button>
              ))}{" "}
            </>
          )}
          {read.note}
        </p>
      );
    }
    const unchanged = now === (MONEY.includes(name) ? centsText(Number(read.value)) : String(read.value));
    if (unchanged) return read.note ? <p className="ad-rcpt__seen">{read.note}</p> : null;
    return (
      <p className="ad-rcpt__seen">
        The computer read:{" "}
        <button
          type="button"
          className="sh-chip"
          onClick={() => set(name, MONEY.includes(name) ? centsText(Number(read.value)) : String(read.value))}
        >
          Use {show(read.value!)}
        </button>
      </p>
    );
  };
  const need = (name: string) => (showMissing && missing.includes(name) ? "Please fill in" : null);
  const amount = (name: keyof Draft & string, label: string, hint?: string) => (
    <TextField
      label={label}
      hint={hint}
      inputMode="decimal"
      placeholder="0.00"
      value={text(name)}
      disabled={!editable}
      error={badAmount(name) ? "Like 12.50" : need(name)}
      onChange={(e) => set(name, e.target.value)}
    />
  );

  const category = setup.categories.find((c) => c.key === text("category"));
  const foreign = text("currency") !== "" && text("currency") !== "CAD";
  const title = entry ? `${entry.label}${entry.vendor ? ` · ${entry.vendor}` : ""}` : "Receipt";

  const footer = entry && (
    <div className="ad-rcpt__foot">
      <div>
        <Button variant="ghost" size="sm" disabled={!previousId} onClick={() => leave(previousId!)}>
          ← Previous
        </Button>
        <Button variant="ghost" size="sm" disabled={!nextId} onClick={() => leave(nextId!)}>
          {editable ? "Skip →" : "Next →"}
        </Button>
      </div>
      {canEdit && (
        <div>
          {editable ? (
            <>
              <Button variant="ghost" onClick={() => setAside("")} disabled={!!busy}>
                Don't count it
              </Button>
              <Button variant="ghost" onClick={save} loading={busy === "save"} disabled={!touched.length || !!busy}>
                Save
              </Button>
              <Button onClick={confirm} loading={busy === "confirm"} disabled={!!busy}>
                {nextId ? "Confirm and next" : "Confirm"}
              </Button>
            </>
          ) : (
            <Button variant="ghost" loading={busy === "reopen"} onClick={() => run("reopen", () => post("reopen"))}>
              Change it
            </Button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <Dialog title={title} size="xl" onClose={() => leave("close")} footer={footer}>
      {!entry ? (
        query.isError ? (
          <Banner tone="error" action={{ label: "Try again", onClick: () => query.refetch() }}>
            {errorMessage(query.error)}
          </Banner>
        ) : (
          <div className="ad-audit__loading">
            <Spinner label="Loading the receipt" />
          </div>
        )
      ) : (
        <div className="ad-rcpt">
          <Paper
            // the accepted new version of a file is another picture
            key={`${id} ${entry.file.state} ${entry.file.bytes}`}
            id={id}
            name={entry.file.name}
            mimeType={entry.file.mimeType}
            driveUrl={canEdit ? entry.file.driveUrl : null}
            onProblem={() => {
              if (entry.file.state !== "ok") return;
              query.refetch();
              queryClient.invalidateQueries({ queryKey: [...RECEIPTS_KEY, "list"] });
            }}
          />
          <div className="ad-rcpt__side">
            <State entry={entry} />
            {error && <Banner tone="error">{error}</Banner>}
            {entry.duplicates.map((d) => (
              <Banner key={d.id}>
                This may be the same purchase as{" "}
                <LinkButton onClick={() => leave(d.id)}>
                  {d.label}
                  {d.vendor ? ` (${d.vendor}, ${paperDay(d.receiptDate)})` : ""}
                </LinkButton>
                . An invoice and the e-Transfer that paid it must be counted only once.
                {canEdit && (
                  <span className="ad-rcpt__choices">
                    <Button size="sm" variant="ghost" onClick={() => setAside(`The same purchase as ${d.label}`)} disabled={!!busy}>
                      It is the same: don't count this one
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() => run("different", () => post("not-duplicate", { otherId: d.id }))}
                    >
                      They are different
                    </Button>
                  </span>
                )}
              </Banner>
            ))}
            {(entry.receiptCount ?? 1) > 1 + entry.sameFile.length && editable && (
              <Banner action={{ label: "Add another", onClick: another }}>
                The computer sees {entry.receiptCount} receipts on this file. Each one needs an entry of its own.
              </Banner>
            )}
            {entry.warnings.map((w) => (
              <Banner key={w} tone={w.startsWith("file_") ? "error" : undefined}>
                {WARNINGS[w] ?? w}
                {w === "file_changed" && canEdit && (
                  <>
                    {" "}
                    Open it in Google Drive and look. If the new file is right, use it: this receipt must then be checked again. If not, put
                    the old version back in Google Drive and press Look for new receipts.
                    <span className="ad-rcpt__choices">
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === "accept"}
                        disabled={!!busy}
                        onClick={() => run("accept", () => post("accept-file"))}
                      >
                        The new file is right: use it
                      </Button>
                    </span>
                  </>
                )}
              </Banner>
            ))}

            <Form onSubmit={save}>
              <div>
                <TextField
                  label="Paid to"
                  required
                  maxLength={160}
                  value={text("vendor")}
                  disabled={!editable}
                  error={need("vendor")}
                  onChange={(e) => set("vendor", e.target.value)}
                />
                {seen("vendor")}
              </div>
              <div>
                <FormRow>
                  <TextField
                    label="Date on the paper"
                    required
                    type="date"
                    max={setup.today}
                    value={text("receiptDate")}
                    disabled={!editable}
                    error={need("receiptDate")}
                    onChange={(e) => set("receiptDate", e.target.value)}
                  />
                  <SelectField
                    label="Currency"
                    required
                    placeholder="Choose"
                    options={currencies(text("currency"))}
                    value={text("currency")}
                    disabled={!editable}
                    error={need("currency")}
                    onChange={(e) => set("currency", e.target.value)}
                  />
                </FormRow>
                {seen("receiptDate", (v) => paperDay(String(v)))}
                {seen("currency")}
              </div>
              <div>
                <FormRow columns={3}>
                  {amount("totalCents", "Total, with tax *")}
                  {amount("gstCents", "GST / HST *")}
                  {amount("otherTaxCents", "PST / QST")}
                </FormRow>
                {seen("totalCents", (v) => paperMoney(+v, text("currency")))}
                {seen("gstCents", (v) => paperMoney(+v, text("currency")))}
                {editable && text("gstCents") === "" && (
                  <LinkButton onClick={() => set("gstCents", "0.00")}>There is no GST on this paper</LinkButton>
                )}
                {seen("otherTaxCents", (v) => paperMoney(+v, text("currency")))}
              </div>
              {foreign && (
                <>
                  {amount("cadTotalCents", "What you paid in Canadian dollars *")}
                  <p className="ad-rcpt__seen">Copy it from your bank or card statement. The tool does not guess an exchange rate.</p>
                </>
              )}
              <div>
                <SelectField
                  label="Category"
                  required
                  hint={category ? `Line ${category.line} of the tax form` : undefined}
                  placeholder="Choose a category"
                  options={setup.categories.map((c) => ({ value: c.key, label: c.label }))}
                  value={text("category")}
                  disabled={!editable}
                  error={need("category")}
                  onChange={(e) => set("category", e.target.value)}
                />
                {category && <p className="ad-rcpt__seen">{category.hint}</p>}
                {seen("category")}
              </div>
              <FormRow>
                <SelectField
                  label="Paid by"
                  placeholder="Not known"
                  options={setup.paymentMethods.map((m) => ({ value: m.key, label: m.label }))}
                  value={text("paymentMethod")}
                  disabled={!editable}
                  onChange={(e) => set("paymentMethod", e.target.value)}
                />
                <TextField
                  label="Business part"
                  type="number"
                  min={1}
                  max={100}
                  suffix="%"
                  hint="100 if all of it"
                  value={text("businessPercent")}
                  disabled={!editable}
                  onChange={(e) => set("businessPercent", e.target.value)}
                />
              </FormRow>
              <div>
                <FormRow>
                  <TextField
                    label="Supplier's GST number"
                    maxLength={40}
                    placeholder="123456789 RT0001"
                    value={text("gstNumber")}
                    disabled={!editable}
                    onChange={(e) => set("gstNumber", e.target.value)}
                  />
                  <TextField
                    label="Receipt or invoice number"
                    maxLength={80}
                    value={text("reference")}
                    disabled={!editable}
                    onChange={(e) => set("reference", e.target.value)}
                  />
                </FormRow>
                {seen("reference")}
              </div>
              <FormRow>
                <SelectField
                  label="Kind of paper"
                  placeholder="Not known"
                  options={setup.docTypes.map((d) => ({ value: d.key, label: d.label }))}
                  value={text("docType")}
                  disabled={!editable}
                  onChange={(e) => set("docType", e.target.value)}
                />
                <div className="ad-rcpt__refund">
                  <CheckboxField
                    label="This is a refund"
                    description="Money that came back: counted as a minus"
                    checked={value("isRefund") === true}
                    disabled={!editable}
                    onChange={(e) => set("isRefund", e.target.checked)}
                  />
                </div>
              </FormRow>
              <TextareaField
                label="Note"
                rows={2}
                maxLength={1000}
                placeholder="For yourself or the accountant"
                value={text("note")}
                disabled={!editable}
                onChange={(e) => set("note", e.target.value)}
              />
              {/* lets Enter save, without a second visible button */}
              <button type="submit" hidden />
            </Form>

            {entry.claim && !touched.length && (
              <p className="ad-rcpt__claim">
                {category?.group === "income" ? "Income for the return" : "Cost for the return"}: <b>{money(entry.claim.amountCents)}</b>
                {" · "}
                {category?.group === "income" ? "GST collected" : "GST to claim back"}: <b>{money(entry.claim.gstCountedCents)}</b>
                {category && category.claimPercent < 100 && ` · only ${category.claimPercent}% of this category counts`}
              </p>
            )}
            <div className="ad-rcpt__more">
              {editable && !["waiting", "reading"].includes(entry.readStatus) && (
                <LinkButton disabled={!!busy} onClick={() => run("read", () => post("read-again"))}>
                  Let the computer read it again
                </LinkButton>
              )}
              {canEdit && (
                <LinkButton disabled={!!busy} onClick={another}>
                  Add another receipt from this file
                </LinkButton>
              )}
              {entry.sameFile.map((s) => (
                <LinkButton key={s.id} onClick={() => leave(s.id)}>
                  Same file: {s.label}
                </LinkButton>
              ))}
            </div>
            <History entry={entry} setup={setup} />
          </div>
        </div>
      )}
      {leaveTo && (
        <ConfirmDialog
          title="Leave without saving?"
          message="You changed something on this receipt and did not save it."
          confirmLabel="Leave without saving"
          cancelLabel="Stay here"
          onCancel={() => setLeaveTo(null)}
          onConfirm={() => {
            const to = leaveTo;
            setLeaveTo(null);
            go(to);
          }}
        />
      )}
      {aside !== null && (
        <Dialog
          title="Don't count this receipt"
          size="sm"
          onClose={() => setAside(null)}
          footer={
            <Button
              disabled={!aside.trim()}
              loading={busy === "exclude"}
              onClick={async () => {
                const done = await run("exclude", () => post("exclude", { reason: aside.trim() }));
                setAside(null);
                if (!done) return;
                flash(`${done.label} is not counted`);
                if (nextId) onOpen(nextId);
                else onClose();
              }}
            >
              Don't count it
            </Button>
          }
        >
          <p className="ad-muted" style={{ marginTop: 0 }}>
            The file stays in Google Drive and nothing is deleted. You can count it again later.
          </p>
          <FilterChips label="Why" value={aside} onChange={setAside} options={SET_ASIDE.map((r) => ({ key: r, label: r }))} />
          <TextField label="Why" maxLength={300} value={aside} onChange={(e) => setAside(e.target.value)} />
        </Dialog>
      )}
    </Dialog>
  );
}

const currencies = (now: string) =>
  [...new Set(["CAD", "USD", "JPY", "EUR", "GBP", "CNY", "HKD", now])].filter(Boolean).map((c) => ({ value: c, label: c }));

/** Where the entry stands, in one line. */
function State({ entry }: { entry: ReceiptDetail }) {
  const reading: Partial<Record<ReceiptDetail["readStatus"], ReactNode>> = {
    waiting: "Waiting for the shop's computer to read it. You can also type the values now.",
    reading: "The shop's computer is reading it now…",
    failed: `The computer could not read it${entry.readError ? ` (${entry.readError})` : ""}. Please type the values.`,
    read: "Read by the computer. Check every value against the paper; what it was not sure of is left empty.",
  };
  return (
    <div className="ad-rcpt__state">
      <ReceiptStatus entry={entry} />
      <span className="ad-muted ad-sm">
        {entry.status === "excluded" ? entry.excludeReason : entry.status === "to_review" ? reading[entry.readStatus] : null}
      </span>
    </div>
  );
}

export function ReceiptStatus({ entry }: { entry: Pick<ReceiptDetail, "status" | "duplicates" | "file"> }) {
  if (entry.status === "excluded") return <StatusBadge>Not counted</StatusBadge>;
  if (entry.file.state !== "ok")
    return <StatusBadge tone="bad">{entry.file.state === "missing" ? "File missing" : "File changed"}</StatusBadge>;
  if (entry.duplicates.length) return <StatusBadge tone="bad">Twice?</StatusBadge>;
  return entry.status === "confirmed" ? <StatusBadge tone="good">Confirmed</StatusBadge> : <StatusBadge tone="warn">To check</StatusBadge>;
}

/** The original file. Opening it is logged by the API. */
function Paper({
  id,
  name,
  mimeType,
  driveUrl,
  onProblem,
}: {
  id: string;
  name: string;
  mimeType: string;
  /** Not for the accountant: the folder is not shared with them. */
  driveUrl: string | null;
  /** The file could not be given: the entry may now say why. */
  onProblem: () => void;
}) {
  const problem = useRef(onProblem);
  problem.current = onProblem;
  const [shown, setShown] = useState<{ url: string; original: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    const urlOf = (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      urls.push(url);
      return url;
    };
    setShown(null);
    setError(null);
    setZoom(false);
    apiBlob(`${RECEIPTS}/${id}/file`)
      .then(async (blob) => {
        const show = mimeType === "image/heic" ? await heicPreview(blob, name) : blob;
        if (live) setShown({ url: urlOf(show), original: urlOf(blob) });
      })
      .catch((e) => {
        if (!live) return;
        setError(errorMessage(e));
        problem.current();
      });
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [id, mimeType, name]);

  return (
    <div className="ad-rcpt__paper">
      {error ? (
        <Banner tone="error">{error}</Banner>
      ) : !shown ? (
        <div className="ad-audit__loading">
          <Spinner label="Loading the file" />
        </div>
      ) : mimeType === "application/pdf" ? (
        <iframe src={`${shown.url}#navpanes=0&view=FitH`} title={name} />
      ) : (
        <button
          type="button"
          className={`ad-rcpt__img ${zoom ? "is-zoomed" : ""}`}
          onClick={() => setZoom((z) => !z)}
          aria-label={zoom ? "Make the picture smaller" : "Make the picture bigger"}
        >
          <img src={shown.url} alt={name} />
        </button>
      )}
      <div className="ad-rcpt__file ad-muted ad-sm">
        <span>{name}</span>
        <span className="ad-rcpt__links">
          {driveUrl && (
            <a className="ui-link" href={driveUrl} target="_blank" rel="noreferrer">
              Google Drive ↗
            </a>
          )}
          {shown && (
            <a className="ui-link" href={shown.original} download={name}>
              Download the original
            </a>
          )}
        </span>
      </div>
    </div>
  );
}

/** Most browsers can't show an iPhone's HEIC photo: a JPEG of it, only for looking at. */
async function heicPreview(blob: Blob, name: string): Promise<Blob> {
  const { openPicture } = await import("./heic");
  const picture = await openPicture(new File([blob], name, { type: blob.type }));
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d")!.drawImage(picture, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("This photo can't be shown here. Download it to look at it."))),
      "image/jpeg",
      0.9,
    ),
  );
}

function History({ entry, setup }: { entry: ReceiptDetail; setup: ReceiptSetup }) {
  const label = (field: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "empty";
    if (MONEY.includes(field)) return centsText(Number(v));
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (field === "fingerprint") return `${String(v).slice(0, 12)}…`;
    const list = { category: setup.categories, paymentMethod: setup.paymentMethods, docType: setup.docTypes }[field];
    return list?.find((x) => x.key === v)?.label ?? String(v);
  };
  return (
    <details className="ad-rcpt__history">
      <summary>History ({entry.history.length})</summary>
      <ol>
        {entry.history.map((h, i) => (
          <li key={i}>
            <b>{h.actor}</b> {ACTIONS[h.action] ?? h.action}
            {h.action === "not_duplicate" && ` ${String(h.changes.with)}`}
            <span className="ad-muted ad-sm"> · {new Date(h.at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}</span>
            {Object.entries(h.changes)
              .filter(([, c]) => c && typeof c === "object" && "to" in c)
              .map(([field, c]) => {
                const { from, to } = c as { from: unknown; to: unknown };
                return (
                  <div key={field} className="ad-sm">
                    {FIELD_NAMES[field] ?? field}: {label(field, from)} → {label(field, to)}
                  </div>
                );
              })}
          </li>
        ))}
      </ol>
    </details>
  );
}
