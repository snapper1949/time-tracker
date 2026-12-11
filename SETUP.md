# Setting up sync and QuickBooks

The app works on its own without any of this; each device just keeps its own data.
These steps add syncing between your Mac, iPad and iPhone, and the
**Send week to QuickBooks** button. About 20–30 minutes, all free.

Nothing secret goes in a chat or in the code: secrets go into GitHub's
encrypted *Secrets* page, and a GitHub Action passes them to Supabase.

## 1. Turn on GitHub Pages (the test link)

Repo → **Settings → Pages** → *Deploy from a branch* → `main` / `/ (root)` → Save.
The app appears at https://snapper1949.github.io/time-tracker/

## 2. Create a Supabase project (database + sign-in)

1. Sign up at https://supabase.com (free plan) and create a **New project**.
   Pick a region near Arizona (e.g. *West US*). Save the **database password**
   somewhere safe (a password manager).
2. Note the **Project ref**: it's the part of the project URL after `/project/`,
   e.g. `abcdefghijklmnop`.
3. **Project Settings → API keys**: copy the **Project URL** and the
   **publishable** (or *anon*) key. These two are public and safe to share;
   send them to Claude in the chat, or paste them into `config.js`.
4. **Authentication → Email templates → Magic link**: add this line to the
   message body so the email includes a 6-digit code (needed for the
   home-screen app on iPhone/iPad):

   ```
   <p>Your code: {{ .Token }}</p>
   ```
5. **Authentication → URL configuration**: set *Site URL* to
   `https://snapper1949.github.io/time-tracker/` and add it under *Redirect URLs*.
6. Create a personal access token at https://supabase.com/dashboard/account/tokens
   (name it "GitHub deploy").

## 3. Create the Intuit (QuickBooks) developer app

1. Go to https://developer.intuit.com and sign in with your QuickBooks login.
2. **Dashboard → Create an app → QuickBooks Online and Payments**, name it
   "Time Tracker", tick the **com.intuit.quickbooks.accounting** scope.
3. Under **Development → Keys & credentials** (sandbox), add this
   **Redirect URI** (replace `YOUR-REF` with your Supabase project ref):

   ```
   https://YOUR-REF.supabase.co/functions/v1/qbo-callback
   ```
4. Copy the sandbox **Client ID** and **Client Secret** for the next step.

Start with the sandbox: it connects to a test company Intuit creates for you,
so nothing touches your real books. To go live later, fill in Intuit's
production questionnaire, add the same redirect URI under **Production**, swap
in the production keys, and set `QBO_ENV` to `production` (step 4).

## 4. Add the secrets to GitHub

Repo → **Settings → Secrets and variables → Actions → New repository secret**.
Add each of these:

| Name | Value |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | the token from 2.6 |
| `SUPABASE_PROJECT_REF` | the project ref from 2.2 |
| `SUPABASE_DB_PASSWORD` | the database password from 2.1 |
| `QBO_CLIENT_ID` | Intuit Client ID |
| `QBO_CLIENT_SECRET` | Intuit Client Secret |

Optional, under the **Variables** tab: `QBO_ENV` = `sandbox` (default) or `production`.

Then **Actions → Deploy backend → Run workflow**. It sets up the database and
the QuickBooks functions. It reruns by itself whenever the backend code changes.

## 5. Use it

1. Open the app → **Settings** → enter your email → type the 6-digit code.
   Do this once on each device. Anything already on a device is uploaded the
   first time you sign in there.
2. **Settings → Connect QuickBooks** and approve access.
3. Pick who the time is recorded for. QuickBooks needs every time entry to
   belong to an employee or a vendor; if you aren't listed, add yourself in
   QuickBooks as a vendor (or a non-payroll employee) and tap *Refresh lists*.
4. On each project → **Edit** → choose its QuickBooks customer and service.
   Tick *Taxable* for design and photography work.
5. **Weekly report → Send week to QuickBooks**. In QuickBooks, create an invoice
   for the customer and the billable time shows up on the right to add. Sales
   tax is worked out there from each line's taxable flag.
