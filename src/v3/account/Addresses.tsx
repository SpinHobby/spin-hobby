import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ChangeEvent } from "react";
import {
  Banner,
  Button,
  Card,
  CardGrid,
  ConfirmDialog,
  Drawer,
  EmptyState,
  Form,
  FormRow,
  SelectField,
  Skeleton,
  StatusBadge,
  TextField,
} from "@/components";
import { useAnnouncer } from "@/components/hooks";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/query";
import { regionMismatch } from "../checkout/addressCheck";
import { formatPhone, formatPostal } from "../checkout/formatInput";
import { POSTAL_RE, PROVINCES, STATES } from "../checkout/regions";
import "./addresses.scss";

type Country = "CA" | "US";

/** One of the shopper's saved addresses, as GET /account/addresses returns it. The default is the one checkout fills in. */
interface SavedAddress {
  id: string;
  firstName: string;
  lastName: string;
  address1: string;
  address2: string | null;
  city: string;
  province: string;
  postalCode: string;
  country: Country;
  phone: string | null;
  isDefault: boolean;
}

const COUNTRY_NAME: Record<Country, string> = { CA: "Canada", US: "United States" };
const COUNTRIES = Object.entries(COUNTRY_NAME).map(([value, label]) => ({ value, label }));

/** The Addresses tab: the shopper's saved addresses, to add, edit, delete and choose the default from. */
export function Addresses({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  // the account is in the key: whoever signs in next in this tab must never be shown someone else's addresses
  const queryKey = ["account", "addresses", userId];
  const saved = useQuery({
    queryKey,
    queryFn: () => api<{ addresses: SavedAddress[] }>("/account/addresses").then((r) => r.addresses),
    // checkout saves an address too, so coming back to this tab always asks again
    staleTime: 0,
  });
  const reload = () => queryClient.invalidateQueries({ queryKey });

  const say = useAnnouncer();
  const start = useRef<HTMLDivElement>(null);
  /** For a change that takes the pressed button away: says what happened, and puts the keyboard at the start of the list. */
  const settle = (message: string) => {
    say(message);
    // once the dialog has closed: the page behind it can't take focus before
    window.setTimeout(() => start.current?.focus({ preventScroll: true }), 0);
  };

  // the address open in the drawer ("new" for an empty form), and the one being asked about in the delete dialog
  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [deleting, setDeleting] = useState<SavedAddress | null>(null);

  if (saved.isPending) {
    return (
      <CardGrid>
        {[1, 2].map((i) => (
          <Skeleton key={i} height={190} />
        ))}
      </CardGrid>
    );
  }

  const addresses = saved.data ?? [];
  const addButton = (
    <div ref={start} tabIndex={-1} data-focus-start="">
      <Button onClick={() => setEditing("new")}>Add an address</Button>
    </div>
  );

  return (
    <>
      {saved.error && (
        <Banner tone="error" action={{ label: "Retry", onClick: () => void saved.refetch() }}>
          {errorMessage(saved.error)}
        </Banner>
      )}
      {addresses.length > 0 ? (
        <>
          {addButton}
          <CardGrid>
            {addresses.map((a) => (
              <AddressCard
                key={a.id}
                address={a}
                onEdit={() => setEditing(a)}
                onDelete={() => setDeleting(a)}
                onChanged={reload}
                onDefault={() => settle(`${a.address1} is now your default address.`)}
              />
            ))}
          </CardGrid>
        </>
      ) : (
        saved.data && (
          <EmptyState title="No saved addresses" action={addButton}>
            Save an address and checkout fills it in for you.
          </EmptyState>
        )
      )}
      {editing && <AddressDrawer address={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {deleting && (
        <DeleteAddress
          address={deleting}
          onClose={() => setDeleting(null)}
          onChanged={reload}
          onDeleted={() => settle("Address deleted.")}
        />
      )}
    </>
  );
}

function AddressCard({
  address: a,
  onEdit,
  onDelete,
  onChanged,
  onDefault,
}: {
  address: SavedAddress;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: () => Promise<void>;
  onDefault: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const makeDefault = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/account/addresses/${a.id}/default`, { method: "PUT" });
      await onChanged();
      onDefault();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      // the welcome step saves an address even when no name was given
      title={`${a.firstName} ${a.lastName}`.trim() || "Shipping address"}
      action={a.isDefault && <StatusBadge tone="good">DEFAULT</StatusBadge>}
      padded
    >
      <address className="acct-address">
        <span>{a.address1}</span>
        {a.address2 && <span>{a.address2}</span>}
        <span>
          {a.city}, {a.province} {a.postalCode}
        </span>
        <span>{COUNTRY_NAME[a.country]}</span>
        {a.phone && <span>{a.phone}</span>}
      </address>
      {error && <Banner tone="error">{error}</Banner>}
      <div className="acct-address__actions">
        <Button variant="ghost" size="sm" aria-label={`Edit ${a.address1}`} onClick={onEdit}>
          Edit
        </Button>
        {!a.isDefault && (
          <Button variant="ghost" size="sm" aria-label={`Make default: ${a.address1}`} loading={busy} onClick={() => void makeDefault()}>
            Make default
          </Button>
        )}
        <Button variant="danger" size="sm" aria-label={`Delete ${a.address1}`} onClick={onDelete}>
          Delete
        </Button>
      </div>
    </Card>
  );
}

function DeleteAddress({
  address: a,
  onClose,
  onChanged,
  onDeleted,
}: {
  address: SavedAddress;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/account/addresses/${a.id}`, { method: "DELETE" });
      await onChanged();
      onClose();
      onDeleted();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      title="Delete this address?"
      message={
        <>
          {error && <Banner tone="error">{error}</Banner>}
          {a.address1}, {a.city} will be removed from your account. Orders you already placed are not changed.
        </>
      }
      confirmLabel="Delete address"
      danger
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={() => !busy && onClose()}
    />
  );
}

type AddressForm = Record<"firstName" | "lastName" | "address1" | "address2" | "city" | "province" | "postalCode" | "phone", string> & {
  country: Country;
};

const EMPTY: AddressForm = {
  firstName: "",
  lastName: "",
  address1: "",
  address2: "",
  city: "",
  province: "",
  postalCode: "",
  country: "CA",
  phone: "",
};

const formOf = ({ id: _id, isDefault: _isDefault, ...a }: SavedAddress): AddressForm => ({
  ...a,
  address2: a.address2 ?? "",
  phone: a.phone ?? "",
});

/** What keeps the form from being sent, by field. The server checks again, and its message shows above the form. */
function formErrors(f: AddressForm) {
  const errors: Partial<Record<keyof AddressForm, string>> = {};
  for (const k of ["firstName", "lastName", "address1", "city", "province"] as const) if (!f[k].trim()) errors[k] = "Required";
  if (!POSTAL_RE[f.country].test(f.postalCode.trim())) errors.postalCode = f.country === "CA" ? "Use A1A 1A1" : "Use 12345";
  // checkout refuses a postal code from another province, so an address like that is no use saved
  else if (f.province) errors.postalCode = regionMismatch(f)?.field;
  return errors;
}

/** The form for a new address, or for changing one. */
function AddressDrawer({ address, onClose, onSaved }: { address: SavedAddress | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<AddressForm>(address ? formOf(address) : EMPTY);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canada = form.country === "CA";
  // nothing is marked wrong before the first try at saving; from then on the marks follow the typing
  const errors = checked ? formErrors(form) : {};
  const mismatch = checked && form.province ? regionMismatch(form) : undefined;

  const set = (k: keyof AddressForm) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const typed = e.target.value;
    setForm((f) => {
      if (k === "country") {
        const country = typed as Country;
        return { ...f, country, province: "", postalCode: formatPostal(f.postalCode, country) };
      }
      return { ...f, [k]: k === "phone" ? formatPhone(typed) : k === "postalCode" ? formatPostal(typed, f.country) : typed };
    });
  };

  const submit = async () => {
    setChecked(true);
    if (Object.values(formErrors(form)).some(Boolean)) return;
    setSaving(true);
    setError(null);
    const { firstName, lastName, phone, ...street } = form;
    try {
      await api(address ? `/account/addresses/${address.id}` : "/account/addresses", {
        method: address ? "PUT" : "POST",
        body: JSON.stringify({ firstName, lastName, phone, address: street }),
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <Drawer title={address ? "Edit address" : "Add an address"} onClose={() => !saving && onClose()}>
      <Form
        onSubmit={() => void submit()}
        actions={
          <>
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {saving ? "Saving…" : "Save address"}
            </Button>
          </>
        }
      >
        {error && <Banner tone="error">{error}</Banner>}
        <SelectField
          label="Country"
          required
          options={COUNTRIES}
          value={form.country}
          onChange={set("country")}
          autoComplete="shipping country"
        />
        <FormRow>
          <TextField
            label="First name"
            required
            maxLength={80}
            value={form.firstName}
            onChange={set("firstName")}
            error={errors.firstName}
            autoComplete="shipping given-name"
          />
          <TextField
            label="Last name"
            required
            maxLength={80}
            value={form.lastName}
            onChange={set("lastName")}
            error={errors.lastName}
            autoComplete="shipping family-name"
          />
        </FormRow>
        <TextField
          label="Address"
          required
          maxLength={120}
          placeholder="Street and number"
          value={form.address1}
          onChange={set("address1")}
          error={errors.address1}
          autoComplete="shipping address-line1"
        />
        <TextField
          label="Apartment, suite, etc."
          maxLength={120}
          value={form.address2}
          onChange={set("address2")}
          autoComplete="shipping address-line2"
        />
        <TextField
          label="City"
          required
          maxLength={80}
          value={form.city}
          onChange={set("city")}
          error={errors.city}
          autoComplete="shipping address-level2"
        />
        <FormRow>
          <SelectField
            label={canada ? "Province" : "State"}
            required
            placeholder={canada ? "Choose a province" : "Choose a state"}
            options={(canada ? PROVINCES : STATES).map(([value, label]) => ({ value, label }))}
            value={form.province}
            onChange={set("province")}
            error={errors.province}
            autoComplete="shipping address-level1"
          />
          <TextField
            label={canada ? "Postal code" : "ZIP code"}
            required
            placeholder={canada ? "A1A 1A1" : "12345"}
            autoCapitalize="characters"
            inputMode={canada ? "text" : "numeric"}
            value={form.postalCode}
            onChange={set("postalCode")}
            error={errors.postalCode}
            autoComplete="shipping postal-code"
          />
        </FormRow>
        {mismatch && <Banner tone="error">{mismatch.message}</Banner>}
        <TextField
          label="Phone"
          type="tel"
          placeholder="416-555-0123"
          value={form.phone}
          onChange={set("phone")}
          autoComplete="shipping tel"
        />
      </Form>
    </Drawer>
  );
}
