import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isOn } from "../../features";
import { api } from "../../lib/api";
import { EVENTS, eventsFromApi, mergeEvents, type EventInfo } from "./data";
import "./useEvents.scss";

/** How long a page that waits (`wait`) holds its events back for the shop's answer, in milliseconds. */
export const EVENTS_WAIT_MS = 1500;

/**
 * The events shoppers read about: the list in the code (data.ts) with the ones staff confirmed in Admin > Homepage > Events (flag
 * "eventsFromAdmin"; the list alone with it off, and no request). While the shop has not answered, or cannot, it is the list alone.
 *
 * `wait` is for a page where a late change would push what someone is reading: `waiting` is then true for up to EVENTS_WAIT_MS (give
 * the part that changes the class "ev-wait"), and an answer later than that is left for the next page opened.
 */
export function useEvents({ wait = false } = {}): { events: EventInfo[]; waiting: boolean } {
  const on = isOn("eventsFromAdmin");
  const { data, isPending } = useQuery({
    queryKey: ["events"],
    queryFn: async () => eventsFromApi(await api<unknown>("/events")),
    enabled: on,
    staleTime: 60_000,
    retry: false,
  });
  const [late, setLate] = useState(false);
  const holding = on && wait && isPending;
  useEffect(() => {
    if (!holding) return;
    const timer = window.setTimeout(() => setLate(true), EVENTS_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [holding]);
  const events = useMemo(() => (on && data && !late ? mergeEvents(EVENTS, data) : EVENTS), [on, data, late]);
  return { events, waiting: holding && !late };
}
