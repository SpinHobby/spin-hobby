/** Whether the address has changed inside the app since the browser loaded it. Kept by RouteAnnouncer. */
let moved = false;

export const noteMovedInApp = (value: boolean) => {
  moved = value;
};

/**
 * The page on screen was reached inside the app, not by a page load or a reload: RouteAnnouncer then puts the focus at its start, so the
 * page leaves the focus alone as it opens. Read it in an effect: while the page is first drawn, it may not have been told yet.
 */
export const movedInApp = () => moved;
