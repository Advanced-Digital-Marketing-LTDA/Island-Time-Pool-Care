# Island Time Pool Care CRM

Frappe CRM v16.9.0 with `itpc_crm`, a Frappe app that adds two-way texting on the main number, SAS call forwarding with call logs, and the fields the GoHighLevel import needs.

| Path | What it is |
| --- | --- |
| `compose.yaml` | Coolify Docker Compose stack |
| `Dockerfile` | Frappe's CRM image, pinned by digest, plus `itpc_crm` |
| `apps/itpc_crm` | The custom app |
| `scripts/ghl_import.py` | GoHighLevel to Frappe CRM import |

## Deploy in Coolify

1. New resource, Docker Compose, this repository, base directory `/crm`, compose file `compose.yaml`.
2. Set the variables in `.env.example`.
3. Give only the `frontend` service a domain: enter `https://ilcp.advanceddigitalmarketingltda.com:8080` in its Domains field. The `:8080` tells Coolify's proxy which container port to send to; people still open `https://ilcp.advanceddigitalmarketingltda.com` on port 443.
4. Deploy. `migrate` creates the site on the first run and runs `bench migrate` on each later deploy.

The stack has its own Coolify network and volumes (`sites`, `logs`, `db-data`, `redis-queue-data`) and publishes no ports. MariaDB and Redis are reachable only inside it. Other Coolify resources are not touched.

To upgrade Frappe CRM, change the tag and digest in `Dockerfile` to a newer `ghcr.io/frappe/crm` release and redeploy.

### After the first deploy

1. Log in as Administrator with `ADMIN_PASSWORD`. Frappe CRM's guided setup offers demo data on the first visit; skip it.
2. Set the site time zone to America/Chicago (Desk, System Settings).
3. CRM Settings, Twilio: account SID and auth token, then API key, secret and TwiML app as Frappe CRM asks.
4. Desk, ITPC Phone Settings: turn on texting, set the main number, and add a forwarding rule per Twilio number with the SAS number it rings.

## Twilio webhooks

| Twilio number setting | URL |
| --- | --- |
| A message comes in (HTTP POST) | `https://ilcp.advanceddigitalmarketingltda.com/api/method/itpc_crm.sms.api.inbound` |
| A call comes in (HTTP POST) | `https://ilcp.advanceddigitalmarketingltda.com/api/method/itpc_crm.voice.api.incoming` |

Every request is checked against the Twilio signature with the auth token in CRM Twilio Settings.

## What the app adds

- **SMS Message**, linked to a lead or deal. A Texts tab on each lead and deal shows the thread, with saved replies and pictures, and updates live. The Text button in the header opens it.
- Texts from an unknown number create a lead with source SMS. Assignees get a notification for each reply.
- STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, REVOKE and OPTOUT add the number to **SMS Opt Out**; START, UNSTOP and YES remove it. Twilio error 21610 also adds it. Opted-out numbers cannot be texted from the CRM.
- Calls to a forwarded number ring SAS and are logged as CRM Call Logs on the lead or deal, with SAS outcome and notes fields for the person who follows up.
- Texts show in each record's Activity tab.

## GoHighLevel import

Create API keys for a CRM user (Desk, User, API Access), then for each GoHighLevel location:

```sh
export GHL_TOKEN=... GHL_LOCATION_ID=...
export FRAPPE_URL=https://ilcp.advanceddigitalmarketingltda.com FRAPPE_API_KEY=... FRAPPE_API_SECRET=...
python3 scripts/ghl_import.py --business "Island Time" --business-number +18323044099 \
  --report ghl-import-island-time.md --dry-run
```

Drop `--dry-run` to write. The script needs Python 3.10 or later and `requests`. Running it again skips what is already imported. The report lists what moved and what stays in GoHighLevel.

## Backups

Coolify's scheduled backups cover the `db-data` and `sites` volumes. `bench --site <site> backup --with-files` in the `backend` container writes a database and files backup to `sites/<site>/private/backups`.
