// Shared QuickBooks Online helpers for the edge functions.
import { createClient, SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export const CLIENT_ID = Deno.env.get('QBO_CLIENT_ID') ?? '';
export const CLIENT_SECRET = Deno.env.get('QBO_CLIENT_SECRET') ?? '';
export const QBO_ENV = (Deno.env.get('QBO_ENV') ?? 'sandbox').toLowerCase();
export const APP_URL = Deno.env.get('APP_URL') ?? 'https://snapper1949.github.io/time-tracker/';
export const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
export const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/qbo-callback`;

export const AUTHORIZE_URL = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const REVOKE_URL = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
const API_BASE = QBO_ENV === 'production'
  ? 'https://quickbooks.api.intuit.com'
  : 'https://sandbox-quickbooks.api.intuit.com';
const MINOR_VERSION = '75';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

export function admin(): SupabaseClient {
  return createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  });
}

const basic = () => 'Basic ' + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`);

export async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: basic(), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`QuickBooks sign-in failed: ${body.error_description || body.error || res.status}`);
  return body as { access_token: string; refresh_token: string; expires_in: number };
}

export async function revoke(token: string) {
  await fetch(REVOKE_URL, {
    method: 'POST',
    headers: { Authorization: basic(), Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  }).catch(() => {});
}

export type Connection = {
  user_id: string; realm_id: string; company_name: string | null;
  access_token: string; refresh_token: string; expires_at: string; settings: Record<string, unknown>;
};

// Returns a connection with a fresh access token, refreshing (and saving the
// rotated refresh token) when it is about to expire.
export async function getConnection(db: SupabaseClient, userId: string): Promise<Connection | null> {
  const { data } = await db.from('qbo_connections').select('*').eq('user_id', userId).maybeSingle();
  if (!data) return null;
  const conn = data as Connection;
  if (new Date(conn.expires_at).getTime() - Date.now() > 120_000) return conn;
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: conn.refresh_token });
  const update = {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  await db.from('qbo_connections').update(update).eq('user_id', userId);
  return { ...conn, ...update };
}

export async function qboFetch(conn: Connection, path: string, init: RequestInit = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${API_BASE}/v3/company/${conn.realm_id}/${path}${sep}minorversion=${MINOR_VERSION}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${conn.access_token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = body?.Fault?.Error?.[0];
    throw new Error(err ? `${err.Message}: ${err.Detail}` : `QuickBooks error ${res.status}`);
  }
  return body;
}

export async function query(conn: Connection, q: string) {
  const body = await qboFetch(conn, `query?query=${encodeURIComponent(q)}`);
  return body.QueryResponse ?? {};
}
