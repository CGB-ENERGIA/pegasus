import { onVercel } from "./storage";

/**
 * Acesso por senha única: `APP_PASSWORD` no ambiente. O login grava um cookie assinado (HMAC) e
 * todas as rotas `/api/*` (menos o próprio login) exigem esse cookie.
 * Sem `APP_PASSWORD`: o acesso é livre localmente, mas **bloqueado** no Vercel.
 */

const COOKIE_NAME = "pegasus_session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

function password() {
  return process.env.APP_PASSWORD ?? "";
}

function secretKey() {
  return `${process.env.SESSION_SECRET || password()}|pegasus-session-v1`;
}

/** O acesso por senha está configurado? */
export function authConfigured() {
  return password().length > 0;
}

/** As rotas da API exigem login? (no Vercel sempre; local só se houver senha) */
export function authRequired() {
  return onVercel || authConfigured();
}

async function sign(payload: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secretKey()), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign"
  ]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

/** Valor do cookie de sessão válido por 7 dias. */
export async function createSessionToken(now = Date.now()) {
  const expires = String(now + SESSION_MS);
  return `${expires}.${await sign(expires)}`;
}

export async function isValidSessionToken(token: string | null | undefined, now = Date.now()) {
  if (!token || !authConfigured()) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || !/^\d+$/.test(expires) || Number(expires) < now) return false;
  return safeEqual(signature, await sign(expires));
}

export function passwordMatches(candidate: string) {
  return authConfigured() && safeEqual(candidate, password());
}

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

/** A requisição traz uma sessão válida (ou o acesso é livre neste ambiente)? */
export async function isAuthenticated(request: Request) {
  if (!authRequired()) return true;
  return isValidSessionToken(readCookie(request, COOKIE_NAME));
}

export function sessionCookie(token: string, secure: boolean) {
  const flags = ["HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${Math.floor(SESSION_MS / 1000)}`];
  if (secure) flags.push("Secure");
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; ${flags.join("; ")}`;
}

export function clearedSessionCookie(secure: boolean) {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
}

// Tentativas de login: poucas por minuto por origem (basta para barrar tentativa em massa).
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 8;

export function loginAllowed(client: string, now = Date.now()) {
  const entry = attempts.get(client);
  if (!entry || entry.resetAt <= now) return true;
  return entry.count < MAX_ATTEMPTS;
}

export function recordLoginFailure(client: string, now = Date.now()) {
  const entry = attempts.get(client);
  if (!entry || entry.resetAt <= now) attempts.set(client, { count: 1, resetAt: now + 60_000 });
  else entry.count += 1;
}

export function clearLoginFailures(client: string) {
  attempts.delete(client);
}
