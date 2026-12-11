// Intuit redirects here after the user approves access. Saves the tokens and
// sends the browser back to the app.
import { admin, APP_URL, query, REDIRECT_URI, tokenRequest } from '../_shared/qbo.ts';

const back = (status: string, message = '') => {
  const url = new URL(APP_URL);
  url.searchParams.set('qbo', status);
  if (message) url.searchParams.set('qbo_message', message.slice(0, 200));
  return Response.redirect(url.toString(), 302);
};

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const state = params.get('state') ?? '';
  const code = params.get('code');
  const realmId = params.get('realmId');
  if (params.get('error')) return back('error', params.get('error') ?? '');
  if (!code || !realmId || !state) return back('error', 'Missing details from QuickBooks.');

  const db = admin();
  const { data: st } = await db.from('qbo_oauth_states').delete().eq('state', state).select().maybeSingle();
  if (!st || Date.now() - new Date(st.created_at).getTime() > 15 * 60_000) {
    return back('error', 'That sign-in link expired. Please try again.');
  }

  try {
    const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI });
    const conn = {
      user_id: st.user_id,
      realm_id: realmId,
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    };
    let company_name: string | null = null;
    try {
      const info = await query({ ...conn, company_name: null, settings: {} }, 'select CompanyName from CompanyInfo');
      company_name = info.CompanyInfo?.[0]?.CompanyName ?? null;
    } catch { /* name is optional */ }
    const { error } = await db.from('qbo_connections').upsert({ ...conn, company_name });
    if (error) throw error;
    return back('connected');
  } catch (err) {
    return back('error', (err as Error).message);
  }
});
