import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import App from "./App";
import { IS_STAGING, markStaging } from "./staging";
import { StagingBadge } from "./StagingBadge";
import { ServerStatus } from "./ServerStatus";
import { API_URL } from "./lib/api";
import { wakeServer } from "./lib/serverStatus";
import { startAnalytics } from "./lib/analytics";
import { queryClient } from "./lib/query";
import { recoverFromStaleRelease } from "./lib/staleRelease";
import { ErrorBoundary } from "./ErrorScreen";
import { isLandingPage, startStorefrontReads } from "./v3/storefront/prefetch";
import { isOn } from "./features";
import { afterFirstPaint, turnOnFonts } from "./fontLoading.js";

if (IS_STAGING) markStaging();
// a tab open across a release reloads once to get the new files instead of failing (src/lib/staleRelease.ts)
recoverFromStaleRelease();
// start a sleeping server waking as soon as the site opens, so the banner shows before the first click
wakeServer(API_URL);
// the home and product pages ask for the store settings and their own data now, before React has drawn anything (App.tsx asks again
// for every storefront page and finds these already on their way)
if (isLandingPage(window.location.pathname)) void startStorefrontReads();
// flag "fontLoading": once the page has painted, its font rules and the first screen's font files, so they are in before it is
// drawn in full (src/fontLoading.js)
if (isOn("fontLoading")) afterFirstPaint(() => turnOnFonts(window.location.pathname === "/"));
// anonymous step counts and browser error reports (src/lib/analytics.ts)
startAnalytics();

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

root.render(
  // server data the pages read is shared and remembered through this (src/lib/query.ts)
  <QueryClientProvider client={queryClient}>
    {/* anything that breaks while a page shows gets the error screen, not a blank page (src/ErrorScreen.tsx) */}
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    {/* the banners get their own boundary: if one breaks it disappears and the page goes on working */}
    <ErrorBoundary quiet>
      <ServerStatus />
      {IS_STAGING && <StagingBadge />}
    </ErrorBoundary>
  </QueryClientProvider>,
);
