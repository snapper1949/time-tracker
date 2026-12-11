// QuickBooks actions for the signed-in user. Called from the app with the
// user's Supabase session; tokens stay on the server.
import {
  admin, AUTHORIZE_URL, CLIENT_ID, cors, getConnection, json, qboFetch, query, REDIRECT_URI, revoke, QBO_ENV,
} from '../_shared/qbo.ts';

type SendItem = {
  id: string; date: string; start: string; end: string; description: string;
  customerId: string; itemId: string; rate?: number | null; billable: boolean; taxable: boolean;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = admin();
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return json({ error: 'Please sign in again.' }, 401);

    const { action, ...args } = await req.json().catch(() => ({}));

    if (action === 'connect') {
      if (!CLIENT_ID) return json({ error: 'QuickBooks app keys are not set up on the server yet.' }, 500);
      const state = crypto.randomUUID();
      await db.from('qbo_oauth_states').insert({ state, user_id: user.id });
      const url = new URL(AUTHORIZE_URL);
      url.search = new URLSearchParams({
        client_id: CLIENT_ID, response_type: 'code', scope: 'com.intuit.quickbooks.accounting',
        redirect_uri: REDIRECT_URI, state,
      }).toString();
      return json({ url: url.toString() });
    }

    const conn = await getConnection(db, user.id);

    if (action === 'status') {
      return json(conn
        ? { connected: true, company: conn.company_name, environment: QBO_ENV, settings: conn.settings }
        : { connected: false, environment: QBO_ENV });
    }
    if (!conn) return json({ error: 'QuickBooks is not connected.' }, 400);

    if (action === 'disconnect') {
      await revoke(conn.refresh_token);
      await db.from('qbo_connections').delete().eq('user_id', user.id);
      return json({ connected: false });
    }

    if (action === 'settings') {
      const settings = { ...conn.settings, ...(args.settings ?? {}) };
      await db.from('qbo_connections').update({ settings }).eq('user_id', user.id);
      return json({ settings });
    }

    if (action === 'lists') {
      const [c, i, e, v] = await Promise.all([
        query(conn, "select Id, DisplayName from Customer where Active = true maxresults 1000"),
        query(conn, "select Id, Name, Type, Taxable, UnitPrice from Item where Active = true and Type in ('Service', 'NonInventory') maxresults 1000"),
        query(conn, "select Id, DisplayName from Employee where Active = true maxresults 1000"),
        query(conn, "select Id, DisplayName from Vendor where Active = true maxresults 1000"),
      ]);
      return json({
        customers: (c.Customer ?? []).map((x: any) => ({ id: x.Id, name: x.DisplayName })),
        items: (i.Item ?? []).map((x: any) => ({ id: x.Id, name: x.Name, taxable: !!x.Taxable, rate: x.UnitPrice ?? null })),
        workers: [
          ...(e.Employee ?? []).map((x: any) => ({ id: x.Id, name: x.DisplayName, type: 'Employee' })),
          ...(v.Vendor ?? []).map((x: any) => ({ id: x.Id, name: x.DisplayName, type: 'Vendor' })),
        ],
      });
    }

    if (action === 'send') {
      const worker = conn.settings?.worker as { id: string; type: 'Employee' | 'Vendor' } | undefined;
      if (!worker?.id) return json({ error: 'Choose who does the work in QuickBooks settings first.' }, 400);
      const items: SendItem[] = Array.isArray(args.items) ? args.items.slice(0, 200) : [];
      const results = [];
      for (const s of items) {
        try {
          const body: Record<string, unknown> = {
            TxnDate: s.date,
            NameOf: worker.type,
            [worker.type === 'Employee' ? 'EmployeeRef' : 'VendorRef']: { value: worker.id },
            CustomerRef: { value: s.customerId },
            ItemRef: { value: s.itemId },
            StartTime: s.start,
            EndTime: s.end,
            Description: s.description?.slice(0, 4000) ?? '',
            BillableStatus: s.billable ? 'Billable' : 'NotBillable',
          };
          if (s.billable) {
            body.Taxable = !!s.taxable;
            if (s.rate != null) body.HourlyRate = Number(s.rate);
          }
          const res = await qboFetch(conn, 'timeactivity', { method: 'POST', body: JSON.stringify(body) });
          results.push({ id: s.id, qboId: res.TimeActivity?.Id });
        } catch (err) {
          results.push({ id: s.id, error: (err as Error).message });
        }
      }
      return json({ results });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
