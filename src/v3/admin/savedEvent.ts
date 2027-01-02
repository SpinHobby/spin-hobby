import type { StoreEvent } from "../types";

/** Whether the shop has the event: one just added has a made-up id until its name is saved. */
export const isSavedEvent = (e: StoreEvent) => !e.id.startsWith("default-") && !e.id.startsWith("new-");
