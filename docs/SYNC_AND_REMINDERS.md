# Optional sync and reminders

The existing app is local-only. The disabled control does not register an account, connect to a server, send mail, or load a secret. No service has been provisioned.

## Design

Status: proposed / pending Greg's approval.

- Keep the browser journal and local JSON export as the source of truth until the user explicitly opts in. Configure a self-hosted endpoint only when sync is enabled. Authenticate each user on that backend and scope journal records to that user. Keep practice data local unless the user separately opts in to syncing it.
- Sync JSON entries by ID and revision, with server-side schema validation. Preserve divergent revisions for review rather than silently overwriting forecasts or their history. Support account deletion and a portable export. Never log claims, notes, or email addresses.
- An opt-in daily backend job checks due dates in the user’s chosen time zone. Deduplicate reminder deliveries per decision and due date and provide a way to unsubscribe. Use a generic email with a link back to the app, not the forecast text. Keep email credentials on the backend.

| Deployment option | Estimated monthly cost | Limits |
| --- | --- | --- |
| Local-only, as shipped | $0 | No sync or reminders; use browser export for off-device copies. |
| Self-hosted on existing hardware or within a free tier | $0 in additional service fees | Requires an always-on host and an existing or free SMTP relay for email. Free quotas can change; disable email or stop provisioning rather than incur charges. |
| Hosted database, scheduler and transactional email | Approximately $5–$25/month for a small deployment | Illustrative only; not authorized, selected, or provisioned. |

Any deployment must work without Devin, keep registration and reminders off by default, and degrade to the local journal if the backend is absent.
