import { useEffect, useRef, useState } from "react";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A form after something was saved: the fields nobody has touched since `before` read as `saved` has them, the edited ones stay as typed. */
export function mergeSaved<T extends object>(form: T, before: T, saved: T): T {
  const edited = (Object.keys(form) as (keyof T)[]).filter((k) => !same(form[k], before[k]));
  return { ...saved, ...Object.fromEntries(edited.map((k) => [k, form[k]])) };
}

/**
 * A form over settings that other buttons save too. When `saved` changes, only the fields without unsaved edits follow it. Call
 * `wasSent` with the fields just saved, before the answer is put in place: they then read as the server keeps them, unless they were
 * edited again meanwhile.
 */
export function useSavedForm<T extends object>(saved: T) {
  const [form, setForm] = useState(saved);
  const before = useRef(saved);
  useEffect(() => {
    const last = before.current;
    before.current = saved;
    setForm((f) => mergeSaved(f, last, saved));
  }, [saved]);
  const wasSent = (fields: Partial<T>) => {
    before.current = { ...before.current, ...fields };
  };
  return { form, setForm, wasSent, dirty: !same(form, saved) };
}
