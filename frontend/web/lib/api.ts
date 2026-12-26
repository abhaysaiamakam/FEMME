/** Calls to FEMME's backend. The access token lives in memory only; nothing health-related is kept in the browser. */
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { server } from './server.js';

type Reply = { status: number; demonstration: boolean; data: any };
const UNREACHABLE = 'FEMME can’t be reached right now. Try again in a moment.';
const parse = (text: string) => { try { return JSON.parse(text); } catch { return null; } };

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

let accessToken: string | null = null;
let demonstration = false;

export const setAccessToken = (token: string | null) => { accessToken = token; };
export const isDemonstration = () => demonstration;
/** Whose session this is, read from the token itself; only used to tell two people's unsaved answers apart. */
const inToken = (name: string): string | null => { try { return JSON.parse(atob(accessToken!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))[name] ?? null; } catch { return null; } };
/** The address she signs in with, for a link sent to it. */
export const emailIsIn = () => inToken('email');
export const whoIsIn = () => inToken('sub');

/**
 * In a browser, calls go to this app's own /api doorway. In the phone app there
 * is no such server: Android makes the request itself and keeps the cookie.
 */

/** Whether FEMME answers at an address, asked before the phone starts to use it. Nothing of hers is sent. */
export async function isFemme(at: string): Promise<boolean> {
  try { const got = await CapacitorHttp.request({ method: 'GET', url: `${at}/api/auth/google/client`, connectTimeout: 10000, readTimeout: 10000 }); return got.status === 200 && Object.keys(got.headers).some((name) => name.toLowerCase() === 'x-femme-demonstration'); } catch { return false; }
}

/** Which phone app the laptop offers. */
export const phoneApp = () => send('GET', '/phone-app');

/** A file as plain text, which is how the phone app carries one. */
export const base64Of = (file: Blob): Promise<string> => new Promise((done, fail) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result).split(',')[1] ?? ''); reader.onerror = () => fail(reader.error); reader.readAsDataURL(file); });
/** Android writes a file's name one byte per letter, so each byte is given as its own letter. */
const plainName = (name: string) => String.fromCharCode(...new TextEncoder().encode(name.replace(/["\r\n\\]/g, '_')));
const formParts = (form: FormData) => Promise.all([...form.entries()].map(async ([key, value]) => (typeof value === 'string' ? { key, value, type: 'string' } : { key, value: await base64Of(value), type: 'base64File', contentType: value.type, fileName: plainName(value.name) })));

async function send(method: string, path: string, body?: unknown, key?: string): Promise<Reply> {
  const headers: Record<string, string> = {}, form = body instanceof FormData ? body : null;
  if (body !== undefined && !form) headers['content-type'] = 'application/json';
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (key) headers['idempotency-key'] = key;
  if (Capacitor.isNativePlatform()) {
    try {
      if (form) headers['content-type'] = `multipart/form-data; boundary=femme${crypto.randomUUID().replaceAll('-', '')}`;
      const response = await CapacitorHttp.request({ method, url: `${server()}${path}`, headers, data: form ? await formParts(form) : body, ...(form ? { dataType: 'formData' as const } : {}), connectTimeout: 10000, readTimeout: form || path.startsWith('/ai/') ? 90000 : 20000 });
      const found = Object.keys(response.headers).some((name) => name.toLowerCase() === 'x-femme-demonstration');
      const data = typeof response.data === 'string' ? (response.data ? parse(response.data) : null) : response.data;
      return { status: response.status, demonstration: found, data };
    } catch {
      return { status: 502, demonstration: false, data: { message: UNREACHABLE } };
    }
  }
  const response = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : form ?? JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, demonstration: !!response.headers.get('x-femme-demonstration'), data: text ? parse(text) : null };
}

let renewing: Promise<boolean> | null = null;
let lost = false;
/** The last renewal failed because FEMME could not be reached, which says nothing about whether she is signed in. */
export const unreachable = () => lost;

/** One renewal at a time: each refresh token works once, so two calls renewing together would end her session. */
export function renewSession(): Promise<boolean> {
  renewing ??= send('POST', '/auth/refresh')
    .then((reply) => {
      if (reply.demonstration) demonstration = true;
      lost = reply.status >= 500;
      if (reply.status < 300) accessToken = reply.data.accessToken;
      return reply.status < 300;
    }, () => { lost = true; return false; })
    .finally(() => { renewing = null; });
  return renewing;
}

/** Account pages that need her session like any other; the rest of /auth is how a session begins or is renewed. */
const HERS = /^\/auth\/(sessions|security-events|mfa|lockdown|logout)/;
/** Her session is fine: it is what she typed that was not right, so it must never sign her out. */
const TYPED: Record<string, string> = { PASSWORD_INVALID: 'That password is not right.', MFA_CODE_INVALID: 'That code is not right. It changes every 30 seconds, and each one works once.' };

export async function api<T = any>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  let reply = await send(method, path, body, key);
  if (reply.status === 401 && accessToken && !TYPED[reply.data?.error] && (!path.startsWith('/auth/') || HERS.test(path))) {
    if (await renewSession()) reply = await send(method, path, body, key);
    else if (lost) throw new ApiError(502, UNREACHABLE);
  }
  if (reply.demonstration) demonstration = true;
  const { status, data } = reply;
  if (status === 401 && accessToken && TYPED[data?.error]) throw new ApiError(403, TYPED[data.error], data.error);
  if (status >= 400) {
    const message = status === 429
      ? 'Too many tries. Wait a little, then try again.'
      : status >= 500 && status !== 502
        ? 'Something went wrong on our side. Try again.'
        : [data?.message].flat().filter(Boolean)[0] ?? 'That didn’t work. Try again.';
    throw new ApiError(status, message, data?.code ?? (/^[A-Z][A-Z_]+$/.test(data?.error) ? data.error : undefined));
  }
  return data as T;
}

/** One of her files, opened only while she looks at it: never kept on the device by FEMME. */
async function fetchFile(path: string): Promise<{ status: number; file: Blob | null }> {
  const headers: Record<string, string> = accessToken ? { authorization: `Bearer ${accessToken}` } : {};
  try {
    if (!Capacitor.isNativePlatform()) { const got = await fetch(`/api${path}`, { headers }); return { status: got.status, file: got.ok ? await got.blob() : null }; }
    const got = await CapacitorHttp.request({ method: 'GET', url: `${server()}${path}`, headers, responseType: 'blob', connectTimeout: 10000, readTimeout: 60000 });
    if (got.status >= 300) return { status: got.status, file: null };
    const type = Object.entries(got.headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
    return { status: got.status, file: new Blob([Uint8Array.from(atob(String(got.data).replace(/\s/g, '')), (c) => c.charCodeAt(0))], { type: type.split(';')[0] }) };
  } catch { return { status: 502, file: null }; }
}
export async function openFile(path: string): Promise<Blob> {
  let got = await fetchFile(path);
  if (got.status === 401 && accessToken) { if (await renewSession()) got = await fetchFile(path); else if (lost) throw new ApiError(502, UNREACHABLE); }
  if (!got.file) throw new ApiError(got.status, got.status === 404 ? 'This file is no longer here.' : got.status === 502 ? UNREACHABLE : got.status === 429 ? 'Too many tries. Wait a little, then try again.' : 'The file could not be opened. Try again.');
  return got.file;
}

/** A file made for her that only leaves with her password: asked for with a POST, on the website. */
export async function takeFile(path: string, body: unknown): Promise<Blob> {
  const ask = () => fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body: JSON.stringify(body) }).catch(() => null);
  let got = await ask(), said = got && !got.ok ? parse(await got.text()) : null;
  if (got?.status === 401 && !TYPED[said?.error]) { if (await renewSession()) { got = await ask(); said = got && !got.ok ? parse(await got.text()) : null; } else if (lost) got = null; }
  if (got?.ok) return got.blob();
  if (!got || got.status === 502) throw new ApiError(502, UNREACHABLE);
  if (TYPED[said?.error]) throw new ApiError(403, TYPED[said.error], said.error);
  throw new ApiError(got.status, got.status === 429 ? 'Too many tries. Wait a little, then try again.' : got.status === 410 ? 'Its time is over. Please ask for a new one.' : got.status >= 500 ? 'Something went wrong on our side. Try again.' : [said?.message].flat().filter(Boolean)[0] ?? 'That didn’t work. Try again.', said?.error);
}

/** Android's web view cannot show a PDF, so the phone draws one page at a time as a picture. The file it draws from is removed at once. */
const pages = registerPlugin<{ draw(options: { data: string; page: number; width: number }): Promise<{ pages: number; image: string }> }>('PdfPages');
const pictures = registerPlugin<Record<'share' | 'save', (file: { data: string; name: string }) => Promise<void>>>('Picture');
/** Hands a picture to the phone: to share it, or to keep it with her photos. */
export const picture = async (how: 'share' | 'save', file: Blob, name: string) => pictures[how]({ data: await base64Of(file), name });
export const drawPage = (data: string, page: number) => pages.draw({ data, page, width: 1400 });

/** What the phone counted about its own use, one number a day. Only the Android app can read it, and only after she allows it in the phone's settings. */
export type PhoneDay = { day: string; signal: string; category?: string; value: number };
export const phoneDays = registerPlugin<{ state(): Promise<{ supported: boolean; allowed: boolean }>; ask(): Promise<void>; read(): Promise<{ days: PhoneDay[] }> }>('PhoneDays');
