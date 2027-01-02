import type { StoreEvent } from "../types";

/** Whether the shop has the event: one just added has a made-up id until its name is saved. */
export const isSavedEvent = (e: StoreEvent) => !e.id.startsWith("default-") && !e.id.startsWith("new-");

/** Whether the event is a row added on this screen that the shop has not made yet. */
export const isNewRow = (e: StoreEvent) => e.id.startsWith("new-");
