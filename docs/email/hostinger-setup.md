# Email setup with Hostinger — every employee sends from their own mailbox

This guide sets up the ERP so that internal mail (task assignments, approvals, comments,
reminders, invitations) is delivered reliably and each person's mail goes out from **their own
Hostinger mailbox** — so a task Priya assigns arrives *from Priya*, and replies reach her.

---

## 1. How the app decides who sends an email

Every email the app sends picks a sender in this order (`lib/mail/send.ts`):

| Order | Sender | Used for |
|---|---|---|
| 1 | **The person who caused the email** — their own verified mailbox | Task assigned, post approved/rejected, comment, project assignment, contract reminder, payslip, client review link… |
| 2 | **The organization mailbox** — the one marked *Default* in Settings → Email | System mail with no person behind it (password reset, overdue reminders, daily report), and anyone who has no mailbox yet |
| 3 | **The server's `SMTP_*` environment settings** | Last resort, if neither of the above works |

If a mailbox's login fails, the app skips it, records the error (Settings → Email shows it), and
tries the next one — so one wrong password never stops mail. Every attempt is written to the
**Delivery log**.

Who **receives** internal mail is each user's **login email** in User Management. Make sure that
is their Hostinger address (e.g. `priya@yourdomain.com`), or mail goes to whatever address is on
their account.

---

## 2. In Hostinger (hPanel)

### 2.1 Create a mailbox per employee
1. hPanel → **Emails** → choose your domain → **Email Accounts** → **Create email account**.
2. Create one per person, e.g. `priya@yourdomain.com`, with a strong password.
3. Create one shared mailbox for system mail, e.g. `erp@yourdomain.com` or `noreply@yourdomain.com`.
   This becomes the organization default.

Employees read their mail in **Hostinger Webmail** (`https://mail.hostinger.com`) or any mail app
— the ERP only *sends*; it does not read inboxes.

### 2.2 Connection details (same for every mailbox)

| Setting | Value |
|---|---|
| SMTP server | `smtp.hostinger.com` |
| Port / security | `465` with **SSL** (recommended) — or `587` with **STARTTLS** |
| Username | the **full** email address, e.g. `priya@yourdomain.com` |
| Password | that mailbox's password |
| (For mail apps only) IMAP | `imap.hostinger.com`, port `993`, SSL |

The app's **Hostinger** preset fills in the server, port and security for you.

### 2.3 Domain records — so mail isn't marked as spam
Without these, Gmail/Outlook may put your mail in spam or reject it.

- **If your domain uses Hostinger's nameservers:** hPanel → Emails → your domain →
  **DNS settings / Email authentication** — make sure SPF, DKIM and DMARC all show as active
  (use "Fix" / "Activate" if offered).
- **If your DNS is elsewhere (Cloudflare, GoDaddy…):** copy the records Hostinger shows on that
  same hPanel page into your DNS provider. Typically:
  - **SPF** (TXT on `@`): `v=spf1 include:_spf.mail.hostinger.com ~all`
    — only **one** SPF record per domain; if one exists, add the `include:` to it.
  - **DKIM**: the TXT/CNAME record(s) hPanel gives you — copy them exactly.
  - **DMARC** (TXT on `_dmarc`): start with `v=DMARC1; p=none; rua=mailto:you@yourdomain.com`
    and tighten to `p=quarantine` once mail is flowing correctly.

DNS changes can take up to a few hours to apply.

### 2.4 Sending limits
Hostinger limits how many emails a mailbox can send per day (depends on your plan — see hPanel →
Emails). Personal mailboxes send only what that person triggers, so this is rarely an issue; if the
organization mailbox sends large daily reports to many people, keep an eye on the Delivery log
for "limit" errors.

---

## 3. On the server (once)

In the server's `.env` (see `.env.example`):

| Variable | Why |
|---|---|
| `CREDENTIALS_ENCRYPTION_KEY` | **Required.** Encrypts saved mailbox passwords. Generate with `openssl rand -hex 32`. Keep it **stable and backed up** — if it changes or is lost, every saved mailbox password must be entered again. |
| `NEXTAUTH_URL` | The app's public address (e.g. `https://erp.yourdomain.com`). Every link in an email is built from it. |
| `NEXT_PUBLIC_APP_NAME` | Your organization name, shown at the top of every email. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | *Optional* last-resort sender. If set, use the system mailbox (e.g. `smtp.hostinger.com`, `465`, `true`, `erp@yourdomain.com`, its password). |

Restart the app after changing `.env`.

---

## 4. In the ERP

### 4.1 Organization mailbox (do this first)
1. **Settings → Email → Mailboxes.**
2. Find the person the system mailbox should belong to (usually the admin) → **Set up**.
3. Provider **Hostinger**, mailbox `erp@yourdomain.com`, its password → **Save & test**.
   The app logs in immediately; "Working" means it is ready.
4. Click the **star** on that row → it becomes the **organization default**.

### 4.2 Each employee's mailbox — two ways
- **Admin sets it up:** Settings → Email → Mailboxes → the person → **Set up** → Hostinger →
  their address and password → **Save & test**. Use the filter *No mailbox yet* to work through
  everyone, and *Login failing* to find problems.
- **Employee sets it up themselves (recommended — the admin never needs their password):**
  each person opens **Profile → My mailbox**, chooses Hostinger, enters their address and
  password, and clicks **Save & test**.

Until a person has a working mailbox, their mail is sent from the organization mailbox, so nothing
is lost in the meantime.

### 4.3 Check it works
1. **Settings → Email → Templates** → pick any email → **Send me a test**. It arrives from *your*
   mailbox with example values.
2. Assign yourself a task from another account — the email should arrive from that person.
3. **Settings → Email → Delivery log** shows every message: *Sent*, *Failed* (with the mail
   server's reason) or *Skipped* (email turned off).

### 4.4 Wording
Settings → Email → **Templates** lists every email the app sends. Edit the subject and message,
insert values like `{{taskTitle}}`, preview it live, send yourself a test, switch an email off, or
reset it to the original wording.

---

## 5. Troubleshooting

| What you see (Settings → Email or the Delivery log) | Meaning | Fix |
|---|---|---|
| `535 … authentication failed` | Wrong address or password, or the mailbox doesn't exist | Check the mailbox in hPanel → Email Accounts; reset its password and enter it again |
| `ETIMEDOUT`, `ECONNREFUSED`, "Greeting never received" | The server can't reach Hostinger on that port | Try port `587` with STARTTLS; some hosting providers block outgoing mail ports — ask them to open 465/587 |
| `CREDENTIALS_ENCRYPTION_KEY is not set` | Server not configured | Add the key to `.env` (section 3) and restart |
| Mail arrives in spam | Domain records missing | Section 2.3 — SPF, DKIM and DMARC must all pass |
| "Skipped — template turned off" | That email is switched off | Settings → Email → Templates → switch it on |
| Someone gets no email at all | Their login email isn't their real address, or their account is inactive | User Management → check their email |
| Mail suddenly fails for everyone after a server move | `CREDENTIALS_ENCRYPTION_KEY` changed | Restore the old key, or re-enter each mailbox password |

The app always sends with the mailbox's own address in **From** (required by SPF/DKIM), so a
person's name appears as the sender but the address is always one Hostinger is allowed to send
for.
