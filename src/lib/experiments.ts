// Two versions of one thing, compared on real visits (Admin > Dashboard > Traffic tests). Each browser tab gets version a (the shop as it
// is) or b (the change being tried) at random and keeps it in sessionStorage until the tab closes. The version goes with the anonymous
// step counts (src/lib/analytics.ts), under the same promise: no cookies, no ids, and a browser that asks not to be tracked is in no
// test. Admin pages are in none either, so staff see what is really set there. A tab in no test sees version a.
import { isOn } from "../features";
import { optedOut } from "./attribution";

const FLAGS = { box_art: "testBoxArt", banner_rotation: "testBannerRotation" } as const;
export type TrafficTest = keyof typeof FLAGS;
export type Version = "a" | "b";
const TESTS = Object.keys(FLAGS) as TrafficTest[];

const keyOf = (test: TrafficTest) => `spinhobby-test-${test}`;

/** Whether a test is switched on where this copy of the site is running. */
export const isTestOn = (test: TrafficTest) => isOn(FLAGS[test]);

const mayTakePart = (test: TrafficTest) => isTestOn(test) && !optedOut() && !location.pathname.startsWith("/admin");

/** The version this tab has in a test; null when it is not in it. */
export function versionOf(test: TrafficTest): Version | null {
  if (!mayTakePart(test)) return null;
  try {
    const kept = sessionStorage.getItem(keyOf(test));
    return kept === "a" || kept === "b" ? kept : null;
  } catch {
    return null;
  }
}

/** Puts this tab in a test, unless it already is or may not be. A tab that cannot keep its version (storage blocked) stays out. */
export function joinTest(test: TrafficTest) {
  if (!mayTakePart(test) || versionOf(test)) return;
  try {
    sessionStorage.setItem(keyOf(test), Math.random() < 0.5 ? "a" : "b");
  } catch {
    /* storage blocked: in no test */
  }
}

/** The version of each test this tab is in, to send with its step counts; undefined when it is in none. */
export function testsJoined(): Partial<Record<TrafficTest, Version>> | undefined {
  const joined: Partial<Record<TrafficTest, Version>> = {};
  for (const test of TESTS) {
    const version = versionOf(test);
    if (version) joined[test] = version;
  }
  return Object.keys(joined).length ? joined : undefined;
}
