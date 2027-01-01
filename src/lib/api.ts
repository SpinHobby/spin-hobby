// The browser talks to exactly one backend: the Spin Hobby API (NestJS).
// Set VITE_API_URL at build time to override; see DEFAULT_API below.

import type { AppUser } from "../v3/types";
import { forgetSavedDetails } from "../v3/checkout/savedDetails";
import { watchedFetch } from "./serverStatus";

// Production builds default to the shop's own address for the API (it points at the Render service, which also still answers at
// https://spin-hobby-server.onrender.com); override with VITE_API_URL. Keep in step with scripts/generate-seo.mjs.
const DEFAULT_API = import.meta.env.PROD ? "https://api.spinhobby.com" : "http://localhost:8080";
export const API_URL: string = (import.meta.env.VITE_API_URL || DEFAULT_API).replace(/\/$/, "");

export type ApiRequest = RequestInit & {
  body?: BodyInit | null;
  /** A request that waits on purpose (Imports waiting for news, up to minutes): not watched, so it never shows the "taking longer" banner. */
  unwatched?: boolean;
};

// ---------------------------------------------------------------- session

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: AppUser;
}
const SESSION_KEY = "spinhobby-session";
const listeners = new Set<(s: Session | null) => void>();

function readSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null");
  } catch {
    return null;
  }
}
let session: Session | null = typeof window === "undefined" ? null : readSession();

function setSession(next: Session | null) {
  session = next;
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage blocked */
  }
  listeners.forEach((fn) => fn(next));
}

export function getSession() {
  return session;
}

/** Keeps the saved account up to date (a role or permission changed since sign-in), without signing in again. */
export function refreshSessionUser(user: AppUser) {
  if (session && JSON.stringify(session.user) !== JSON.stringify(user)) setSession({ ...session, user });
}

export function onSessionChange(fn: (s: Session | null) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// Another tab signed in or out.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === SESSION_KEY) {
      session = readSession();
      listeners.forEach((fn) => fn(session));
    }
  });
}

let refreshing: Promise<Session | null> | null = null;
function refreshSession(): Promise<Session | null> {
  const current = session;
  if (!current) return Promise.resolve(null);
  refreshing ??= request<Session>("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken: current.refreshToken }) }, null)
    .then((next) => {
      setSession(next);
      return next;
    })
    .catch(() => {
      setSession(null);
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** A token that is valid for at least another minute (refreshing if needed). */
async function accessToken() {
  if (!session) return null;
  if (session.expiresAt * 1000 - Date.now() < 60_000) return (await refreshSession())?.accessToken ?? null;
  return session.accessToken;
}

// ---------------------------------------------------------------- requests

async function request<T>(path: string, init: ApiRequest, token: string | null): Promise<T> {
  const headers = new Headers(init.headers);
  // A FormData body sets its own Content-Type (with the multipart boundary).
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    // watched: a sleeping or booting server shows the "waking up" banner, and reads wait for it (see serverStatus.ts)
    const { unwatched, ...rest } = init;
    response = unwatched
      ? await fetch(`${API_URL}${path}`, { ...rest, headers })
      : await watchedFetch(API_URL, `${API_URL}${path}`, { ...rest, headers });
  } catch {
    throw Object.assign(new Error("Can't reach the shop server. It may be starting up: wait a moment and try again."), { status: 0 });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    throw Object.assign(new Error(payload.error ?? "The request could not be completed."), { status: response.status, payload });
  }
  return payload as T;
}

export async function api<T>(path: string, init: ApiRequest = {}): Promise<T> {
  const token = await accessToken();
  try {
    return await request<T>(path, init, token);
  } catch (error) {
    // Token revoked or expired early: refresh once and retry.
    if ((error as { status?: number }).status === 401 && token) {
      const next = await refreshSession();
      if (next) return request<T>(path, init, next.accessToken);
    }
    // The owner suspended or banned this account: carry on as a guest; the error says why and until when.
    const code = (error as { payload?: { code?: string } }).payload?.code;
    if (token && (code === "account_suspended" || code === "account_banned")) setSession(null);
    throw error;
  }
}

/** Fetches a file from the API as a Blob (a photo for the editor), signed in like any other request. */
export async function apiBlob(path: string): Promise<Blob> {
  const token = await accessToken();
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new Error("Can't reach the shop server. Check your connection and try again.");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error ?? "That photo could not be loaded.");
  }
  return response.blob();
}

/** Extras for apiFile; each is off unless asked for, so the photo tools keep their behaviour. */
export interface ApiFileOptions {
  /** The message when the server's error has none of its own (default: "The photo could not be processed."). */
  fallbackError?: string;
  /** Token revoked or expired early: refresh once and retry, as api() does. */
  retryOn401?: boolean;
  /** Watched, as api() requests are: a sleeping or booting server shows the "waking up" banner (see serverStatus.ts). */
  watched?: boolean;
}

/** Sends a request (usually a photo as a form) and returns the file that comes back plus the response headers. */
export async function apiFile(
  path: string,
  init: ApiRequest = {},
  options: ApiFileOptions = {},
): Promise<{ blob: Blob; headers: Headers }> {
  const send = async (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    let response: Response;
    try {
      response = options.watched
        ? await watchedFetch(API_URL, `${API_URL}${path}`, { ...init, headers })
        : await fetch(`${API_URL}${path}`, { ...init, headers });
    } catch {
      throw new Error("Can't reach the shop server. Check your connection and try again.");
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw Object.assign(new Error(payload.error ?? options.fallbackError ?? "The photo could not be processed."), {
        status: response.status,
      });
    }
    return { blob: await response.blob(), headers: response.headers };
  };
  const token = await accessToken();
  try {
    return await send(token);
  } catch (error) {
    if (options.retryOn401 && token && (error as { status?: number }).status === 401) {
      const next = await refreshSession();
      if (next) return send(next.accessToken);
    }
    throw error;
  }
}

// ---------------------------------------------------------------- sign-in

export type OAuthProvider = "google" | "discord";
/** `username`: the email box also accepts the staging admin username (staging site only). */
export interface AuthProviders {
  password: boolean;
  signup?: boolean;
  google: boolean;
  discord: boolean;
  dev?: boolean;
  username?: boolean;
  /** Staging only: a browser that signed in once with the staging admin password may sign in with one click (quickSignIn). */
  quick?: boolean;
}

let providersPromise: Promise<AuthProviders> | null = null;
export function authProviders(): Promise<AuthProviders> {
  providersPromise ??= request<AuthProviders>("/auth/providers", {}, null).catch(() => ({ password: true, google: false, discord: false }));
  return providersPromise;
}

export async function signInWithPassword(email: string, password: string) {
  setSession(await request<Session>("/auth/login", { method: "POST", body: JSON.stringify({ email: email.trim(), password }) }, null));
  // a name with no "@" is the staging admin's: the server remembers this browser, so next time it is one click
  if (!email.includes("@")) void rememberStagingDevice();
}

/* ---------- Staging: one-click sign-in on a remembered device ----------
 * Staging is public, so there is no open "sign in as owner" button. A browser that has signed in once with the staging admin name
 * and password is given a device key (kept in this browser only); with it, the sign-in page shows "Sign in as owner / staff". The
 * server signs the key, forgets every device when the staging password changes, and the key runs out by itself. */
const DEVICE_KEY = "sh.staging.device";

/** Whether this browser holds a staging device key. */
export function hasStagingDevice() {
  try {
    return Boolean(localStorage.getItem(DEVICE_KEY));
  } catch {
    return false;
  }
}

async function rememberStagingDevice() {
  try {
    const { key } = await api<{ key: string }>("/auth/staging/device", { method: "POST" });
    localStorage.setItem(DEVICE_KEY, key);
  } catch {
    /* not staging, an older server, or storage blocked: sign-in by password still works */
  }
}

/** Staging: signs this remembered browser in as the owner or the staff account. A key the server no longer accepts is dropped. */
export async function quickSignIn(role: "owner" | "staff") {
  let key: string | null = null;
  try {
    key = localStorage.getItem(DEVICE_KEY);
  } catch {
    /* storage blocked */
  }
  if (!key) throw new Error("This browser is not remembered yet. Sign in with the staging name and password once.");
  try {
    setSession(await request<Session>("/auth/staging/quick", { method: "POST", body: JSON.stringify({ key, role }) }, null));
  } catch (e) {
    try {
      localStorage.removeItem(DEVICE_KEY);
    } catch {
      /* storage blocked */
    }
    throw e;
  }
}

/** Creates a customer account and signs straight in; the server emails a 6-digit code to confirm the address (see Welcome). */
// Set by a fresh sign-up so the welcome message can say "welcome" rather than "welcome back".
let justSignedUp = false;
export function consumeSignupFlag() {
  const v = justSignedUp;
  justSignedUp = false;
  return v;
}

/** Email and password only: the name, phone and address are asked for after the email is confirmed (src/v3/welcome). */
export async function signUpWithPassword(email: string, password: string) {
  justSignedUp = true;
  const session = await request<Session & { emailCodeQueued?: boolean }>(
    "/auth/signup",
    { method: "POST", body: JSON.stringify({ email: email.trim(), password }) },
    null,
  );
  firstCodeQueued = Boolean(session.emailCodeQueued);
  setSession(session);
}

// The shop hit its email limit for today, so the sign-up code waits in the queue (it arrives later and lasts 2 days).
let firstCodeQueued = false;
export const firstCodeWasQueued = () => firstCodeQueued;

/** Sends the browser to Google/Discord; it comes back to the same page (see completeOAuthRedirect). */
export async function signIn(provider: OAuthProvider, returnPath = window.location.pathname) {
  const { url } = await request<{ url: string }>(
    `/auth/oauth-url?provider=${provider}&redirectTo=${encodeURIComponent(window.location.origin + returnPath)}`,
    {},
    null,
  );
  window.location.assign(url);
}

export interface AuthRedirectResult {
  type: string | null;
  error: string | null;
}

/**
 * After Google/Discord, or after a password-recovery email link, Supabase returns tokens (or an
 * error) in the URL hash. Turns a success into a session; always reports what happened so callers
 * that care (the reset-password page) can react — e.g. an expired recovery link.
 */
export async function completeOAuthRedirect(): Promise<AuthRedirectResult | null> {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const access = hash.get("access_token");
  const refresh = hash.get("refresh_token");
  const type = hash.get("type");
  const error = hash.get("error_description") ?? hash.get("error_code") ?? hash.get("error");
  if (!access || !refresh) return error ? { type, error } : null;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  const me = await request<{ user: AppUser }>("/auth/me", {}, access).catch(() => null);
  if (!me) return { type, error: "Your session could not be loaded." };
  setSession({
    accessToken: access,
    refreshToken: refresh,
    expiresAt: Number(hash.get("expires_at") ?? Math.floor(Date.now() / 1000) + 3600),
    user: me.user,
  });
  return { type, error: null };
}

/** Requests a password-reset email; always resolves, even for an unknown address. */
export async function requestPasswordReset(email: string, redirectTo: string) {
  await request("/auth/reset", { method: "POST", body: JSON.stringify({ email: email.trim(), redirectTo }) }, null);
}

/** Sets a new password for the signed-in caller (a normal session or a temporary recovery one). */
export async function updatePassword(password: string) {
  await api("/auth/password", { method: "POST", body: JSON.stringify({ password }) });
}

/** Saves the signed-in shopper's own name; the reply is the updated user. */
export async function updateProfileName(firstName: string, lastName: string) {
  const { user } = await api<{ user: AppUser }>("/account/profile", {
    method: "PUT",
    body: JSON.stringify({ firstName, lastName }),
  });
  refreshSessionUser(user);
  return user;
}

/** True when this page was opened from a password-reset email (its tokens are still in the URL). */
export function isRecoveryLink() {
  return new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
}

/** The shopper's own sign-out (a session that ends by itself keeps what they are typing at checkout). */
export async function signOut() {
  const token = session?.accessToken;
  forgetSavedDetails();
  setSession(null);
  if (token) await request("/auth/logout", { method: "POST" }, token).catch(() => undefined);
}
