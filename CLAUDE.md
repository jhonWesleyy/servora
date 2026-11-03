# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

AtendePro is a multi-tenant B2B SaaS for small technical-service companies (1–10 technicians: HVAC, appliance repair, pest control, building/home maintenance, electrical, plumbing), starting in São Paulo (ADR 0008; it used to target barbershops, which is gone from code and docs). Phases 1 and 2 are done; phase 3 (field-service operations) is in progress: the Django Core exists in `core_saas/` (foundation, `crm` with service addresses, `scheduling`, `quotes`, `work_orders`, JWT auth, internal API); the FastAPI Messaging & AI skeleton exists in `messaging_ai/`; the React SPA lives in `frontend/` (login, tenant choice, agenda, confirmations, conversations, customers, quotes, work orders, settings, team invitations).

## Language

Code identifiers stay in English. **Comments, docstrings and user-facing copy are written in Portuguese (pt-BR)**: the owner wants the published code to read as theirs and to be easy to maintain. Keep new comments in Portuguese, explain the *why*, and don't comment what a good name already says. The README is in Portuguese; CLAUDE.md stays in English.

## Commands

Postgres and Redis run via Docker Compose at the repo root (one cluster, one database per service; `docker/postgres/init.sql` creates the messaging databases on a fresh volume). Both services use `uv` with Python 3.14 and each needs its own `.env` (copy `.env.example`); `INTERNAL_SERVICE_TOKEN` must match in both.

### Django Core (`core_saas/`, Django 5.2 LTS)

```bash
docker compose up -d --wait                         # from repo root: start Postgres
uv sync                                             # install deps
uv run python manage.py migrate
uv run python manage.py runserver
uv run python manage.py createsuperuser             # internal admin at /admin/
uv run pytest                                       # all tests (needs Postgres running)
uv run pytest tenants/tests.py::test_member_reads_current_tenant   # single test
uv run ruff check . && uv run ruff format .
uv run lint-imports                                 # app boundary contracts ([tool.importlinter] in pyproject.toml)
uv run pyright                                      # type check (also in CI, must stay at 0 errors)
uv run pytest --cov                                 # with coverage (config in [tool.coverage.*])
uv run python manage.py makemigrations --check --dry-run
uv run python manage.py send_emails --loop          # e-mail retries + forgot-password mails (ADR 0007)
```

### Messaging & AI (`messaging_ai/`, FastAPI + SQLAlchemy async + Alembic)

```bash
uv run uvicorn app.main:app --reload --port 8001
uv run alembic upgrade head
uv run alembic revision --autogenerate -m "..."    # then review the file
uv run alembic check                                # models vs migrations
uv run lint-imports                                 # layer contracts ([tool.importlinter] in pyproject.toml)
uv run pyright && uv run pytest --cov
uv run pytest                                       # uses atendepro_messaging_test (schema built from models)
uv run pytest tests/test_webhooks.py::test_duplicate_event_is_ingested_once
uv run ruff check . && uv run ruff format .
uv run python -m app.cli create-channel-account --tenant-id <uuid> --name "..." [--outbound-url URL]   # prints webhook URL + HMAC secret
uv run arq app.worker.WorkerSettings              # background worker (needs Redis): confirmation requests + outbox delivery
```

### Frontend (`frontend/`, React + TypeScript + Vite)

```bash
npm install
npm run dev            # http://localhost:5173, proxies /api to Django on :8000 (run both)
npm test               # Vitest; npx vitest run src/lib/api.test.ts for one file
npm run test:coverage  # with v8 coverage (what CI runs)
npm run typecheck && npm run lint && npm run build
```

CI (`.github/workflows/ci.yml`, GitHub Actions) runs the same checks on every push to `main` and every PR: one job per service, each with its own throwaway Postgres; CI env values mirror `.env.example` (Core with `DJANGO_DEBUG=true`, Messaging gets a fresh Fernet key). It also runs pyright and coverage (printed in the run summary, no minimum yet). Dependabot (`.github/dependabot.yml`) opens one grouped PR per ecosystem weekly and never bumps Django past the 5.2 LTS. Keep CI in sync when a check is added here.

Demo data for local login: `uv run python manage.py seed_demo` in `core_saas/` (DEBUG only) → "Clima Demo Climatização" (HVAC) with technicians, services, today's and tomorrow's visits, one work order and one sent quote (its approval link is printed); owner `demo@atendepro.local`, staff `equipe@atendepro.local` and technician `tecnico@atendepro.local` (staff linked to Carlos Mendes, lands on `/hoje`), all with password `demo-atendepro`.

## Django Core conventions (`core_saas/`)

- Apps live directly under `core_saas/` (`tenants`, `identity`, `permissions`, `audit`, `crm`, `scheduling`, `quotes`, `work_orders`, `integrations`, `conversations`, `emails`, plus `common` for shared bases); `config/` holds settings/urls. Settings are a single env-driven `config/settings.py`. Remaining domain apps from `docs/architecture.md` (billing) are added as needed, not pre-created empty. Each app exposes `api.py` (serializers + views) and `urls.py`, mounted at `/api/v1/<app>/`.
- App boundaries are enforced by import-linter contracts in `pyproject.toml` (run in CI): the foundation (`tenants`, `identity`, `permissions`, `audit`, `emails`) never imports domain apps; `crm` doesn't import scheduling/quotes/work_orders; `scheduling`/`work_orders` don't import `quotes` (quote → work order is one-way); only `integrations` (and `conversations`, the chat proxy) import `integrations`/`httpx`; no app imports `config`. Contracts forbid indirect imports too. Tests and `seed_demo` may cross layers; `test_*.py` files that do are listed by name (no partial wildcards). Known exceptions not yet covered: `scheduling` ↔ `work_orders` import each other, and `common.document_serializers` imports `crm`/`scheduling`. Fix the import rather than loosening a contract; change a contract only with a reason in the commit.
- List endpoints must not run more queries as rows grow: `config/test_query_counts.py` measures the main lists (day agenda, customers, quotes, work orders) with 1 and 5 complete records. A new list or a new nested field in a list serializer gets a case there, and the fix is `select_related`/`prefetch_related`/annotations, never raising the expected count.
- Every model inherits `common.models.BaseModel` (UUID pk, timestamps). Business tables inherit `TenantScopedModel` (mandatory `tenant` FK, `.for_tenant()` queryset). Its default manager is deliberately unscoped, so request-facing code must scope explicitly.
- Tenant APIs: the client sends `X-Tenant-ID`; `permissions.drf.IsTenantMember` accepts it only if the user has an active `Membership` in an active tenant, then sets `request.tenant` / `request.membership`. Viewsets over tenant data use `common.views.TenantScopedMixin` (listed **first** in bases), which filters querysets and sets `tenant` on create; non-queryset tenant views use `TenantAPIMixin`. Serializers must never expose `tenant` as writable, and every writable FK/M2M to a tenant-scoped model must use `common.serializers.TenantPrimaryKeyRelatedField` (a plain `PrimaryKeyRelatedField` would accept another tenant's IDs). Read UUID and date query params with `common.views.uuid_param` / `date_param` (400 instead of 500); `requested_period(request)` turns `date_from`/`date_to` into tenant-timezone instants (`common/dates.py::start_of_day`).
- Authorization: each tenant view declares `tenant_permissions = {"read": "<module>.view", "write": "<module>.manage"}`; role → permission codes live in `permissions/roles.py` (`owner`/`admin`/`staff`, fixed in code for now). New modules add their codes there.
- Team access (ADR 0004, 0007): people join through `Invitation`s (`identity/invitations.py`): one-time link token, only its SHA-256 stored, 7 days, a new invite or `resend` replaces the old one and e-mails the invitee. Public `auth/invitations/<token>/` (preview) and `.../accept/` (new account, or the existing account's password) log in like `login/`. Only the e-mailed link carries `?e=` (`email_proof`, signed invitation id the inviter never sees); accepting with it sets `User.email_confirmed`. An unconfirmed account (created from a copied link) can be reclaimed (new password, old sessions blacklisted, all previous memberships deactivated) only with that proof; without it the current password is required. With the proof *and* the current password it is a normal accept that keeps other memberships (preview returns `unconfirmed_account` so the page offers "Usar minha senha atual"). Accept re-checks the inviter's authority; changing a member revokes their open links. Create/resend send at most one e-mail per address and tenant every `RESEND_INTERVAL` (else 429, old link stays valid) and are throttled per user (`invitations` scope).
- E-mail (ADR 0007): only `emails/services.py::queue_email` sends mail. It stores an `OutgoingEmail` in the caller's transaction, delivers right after commit (`deliver_now=False` leaves it to the command, e.g. forgot-password so timing doesn't reveal accounts) and wipes the body once sent or given up; `manage.py send_emails --loop` retries with backoff, survives failed rounds (logs, swaps the DB connection) and purges resolved rows after 90 days (`RETENTION`). Templates live in `emails/templates/emails/<name>.txt|.html` (`base.html` + `action_url`/`action_label`). Dev uses the console backend (mail shows in the runserver log, or in the `send_emails` output for mail it sends, like forgot-password). Account links live in `identity/accounts.py` (signed tokens): e-mail confirmation (`auth/email/confirm/<token>/`, requires the account's own JWT session so the address owner never confirms an account someone else created; resend via `me/email-confirmation/`) and password reset (`auth/password/forgot/`, `auth/password/reset/<token>/`, ends other sessions, confirms the e-mail, logs in). `/me/` returns `email_confirmed`. `PATCH /members/{id}/` changes `role`/`is_active`; nobody edits their own access and only owners touch owners, so an owner always remains.
- `User` (in `identity`) logs in by e-mail and is global; tenant access is only through `Membership`. `is_staff`/`is_superuser` mean the internal SaaS team (Django admin = `admin_panel` for now), never a tenant's employees.
- Domain code may raise Django's `ValidationError`; `common.exceptions.exception_handler` turns it into a DRF 400.
- Rows referenced by history (customers, services, professionals, appointments) are never deleted via API: deactivate or cancel instead.
- Scheduling: `scheduling/services.py::check_slot` is the only place that decides whether a booking fits (active pro/service, pro offers service, inside working hours in the tenant's `timezone`, no time off, no overlap). A Postgres `ExclusionConstraint` (btree_gist) is the race-proof backstop; wrap appointment writes in `booking_conflict_guard()`. `ends_at` and `price` are computed server-side. Status changes go through `Appointment.transition_to` and are audited.
- CRM: phones are stored as digits with country code (`crm.models.normalize_phone`, BR numbers get `55`) so Messaging can match WhatsApp numbers; unique per tenant. Communication consent is one row per customer+channel, with history in the audit log.
- Service addresses (`crm.Address`, `/crm/addresses/?customer=&active=1`): a customer has many, never deleted (deactivate), at most one `is_primary` and it is always active; every write goes through `crm/addresses.py::save_address`, which keeps exactly one primary among the active ones. `summary` is the one-line text the API builds (the SPA links it to Google Maps via `src/lib/address.ts`, no API key). Appointments, quotes and work orders (`PricedDocument.address`) point to an address; `resolve_address` checks it belongs to the same customer and is active, and when `address` is omitted on create (or when the customer changes) picks the default: the work order's address for a visit linked to one, else the customer's primary. Quote → work order copies it.
- Visits ↔ work orders: `Appointment.work_order` (a work order can have many visits: diagnosis, execution, return). The OS must be the same customer's and open to receive a new visit; `GET /scheduling/appointments/?work_order=` lists them. Completing a visit does not complete the OS (yet).
- Field progress (technician's "Hoje" screen): `Appointment.en_route_at` / `started_at` are timestamps, not statuses (the visit stays scheduled/confirmed until completed, so confirmations and the overlap constraint are untouched). Actions `en-route/` and `start/` (`scheduling.manage`, audited) only work on open visits that haven't started; a started visit can't become `no_show`. Starting a visit whose work order is open or on hold puts the OS in progress (`work_orders.services.start_for_visit`, logged in its history). `/me/` returns each membership's `professional_id` (its active linked technician).
- Product vocabulary (ADR 0008): code and API keep the generic names (`Professional`, `Appointment`, `customer`), but every user-facing text says técnico, visita, cliente (feminine "visita": "Nenhuma visita marcada", "Visita de Ana cancelada"). Backend error messages and status labels follow it (`AppointmentStatus.NO_SHOW` = "Cliente ausente"). Never reintroduce barbershop/salon wording or per-segment vocabulary. `Tenant.segment` (`tenants.models.Segment`: hvac, appliance_repair, pest_control, maintenance, electrical, plumbing, other) is editable by `tenant.manage` and never changes UI copy; it exists for reports, starter catalogs and segment-specific rules later (e.g. PMOC for HVAC).
- Quotes and work orders are `common.documents.PricedDocument`s with `LineItem`s (`items` related name). Write them through `common.document_serializers.PricedDocumentSerializer`, which assigns the per-tenant `number` (`tenants.sequences.next_number`, race-safe counter row), replaces the whole item list and recomputes `subtotal`/`total` server-side (item `description`/`unit_price` default from the service). Quotes are editable only as `draft`; expiry is computed (`is_expired`), not stored; `convert` (needs `work_orders.manage` too) copies an approved quote into a work order via `work_orders.services.create_from_quote`. Work orders are frozen once completed/cancelled and keep a tenant-facing `WorkOrderHistory` besides the audit log.
- Record critical events with `audit.services.record(action, target=..., changes=..., request=...)`; `AuditLog` is read-only in the admin.
- API is versioned under `/api/v1/`.
- Auth (`identity/auth.py`, simplejwt): `POST auth/login/` returns `{"access"}` (15 min; SPA keeps it in memory, sends `Authorization: Bearer`) and sets the refresh token **only** as an httpOnly cookie scoped to `/api/v1/auth/`; `auth/refresh/` rotates it (old one blacklisted), `auth/logout/` blacklists it. The SPA must call with `credentials: "include"` and refresh on page load / on 401. Login is throttled (`auth_login` scope) and audited, including failures. Session auth and `/api-auth/` exist only when `DEBUG` (browsable API). CORS origins come from `DJANGO_CORS_ALLOWED_ORIGINS`; `X-Tenant-ID` is an allowed header.
- Customer quote approval (ADR 0008): `quotes/approvals.py` is the only place that applies a customer's answer. A sent quote exposes `approval_url` (`/orcamento/<signed token>`; the token carries the quote id and `sent_at`, so revising and resending kills old links). Public `GET /api/v1/public/quotes/<token>/` shows only what the customer needs (items, totals, validity, notes; money as strings) and `.../approve/` / `.../reject/` (`{"reason"}`) are throttled (`public_quote`). Approving promotes a lead (`quotes.services.promote_lead`, shared with the panel's `approve`), then converts and opens the work order right away (`create_from_quote`); everything is audited with `by: customer`, `via: link` and no actor. Staff can still record approvals made by phone with `approve`/`reject`.
- Appointment confirmation (ADR 0005): `scheduling/confirmations.py` is the only place that claims due requests (2–24 h ahead, once, `skip_locked`) and applies customer answers (`respond`, audited with `by: customer` and `via`). Public link `/api/v1/public/appointments/<signed token>/` (+ `confirm/`, `cancel/`), throttled; the office list is `GET /scheduling/appointments/confirmations/?date=` (needs `scheduling.manage`). Cache/throttle use Redis when `REDIS_URL` is set (tests force locmem in conftest); `PUBLIC_APP_URL` builds customer links.
- Internal chat (ADR 0006): `conversations/` has no models; its views (`TenantAPIMixin`, `conversations.view`/`conversations.reply`) proxy to Messaging through `integrations/messaging.py` (`httpx`, `MESSAGING_API_URL`, `get_messaging_client()` is what tests monkeypatch) always with `request.tenant.id`, add the CRM `customer` ({id, name}, own tenant only) and turn Messaging failures into 404/503. Replies are audited without their text.
- Internal API for other services lives in `integrations/internal.py`, mounted at `/internal/v1/` (not under `/api/v1/`): `InternalAPIView` authenticates with the shared `INTERNAL_SERVICE_TOKEN`, never user JWTs; callers pass `tenant_id` explicitly. Current contract: `POST customers/resolve/` (find by phone or create lead, audited), `POST confirmations/due/` and `POST confirmations/respond/`.
- Every change to tenant isolation needs a test proving cross-tenant access fails (see `tenants/tests.py`).

## Messaging & AI conventions (`messaging_ai/`)

- Package `app/`, one subpackage per module from `docs/architecture.md` as it becomes needed (currently `channels`, `conversations`, `integration_logs`, `webhooks`, `delivery`, `automations`, `internal`). Import every model in `app/models.py` so Alembic/tests see it.
- Layers are enforced by import-linter (`pyproject.toml`, run in CI): entry points (`main`/`worker`/`cli`) → `webhooks` | `internal` → `automations` → `delivery` → `conversations` | `integration_logs` → `channels` → `core_client` | `crypto` | `ratelimit` → `db` → `config`; each layer imports only those below. Only `core_client`, `channels` and `delivery` import `httpx` directly.
- Own database (`atendepro_messaging`); Core data (`tenant_id`, `customer_id`) are plain UUID columns, no cross-DB FKs. Anything owned by the Core goes through `app/core_client.py` (`CoreClient`, `CoreDep`); it raises `CoreError`, and callers must degrade gracefully (never drop an inbound message because the Core is down).
- Webhooks: `POST /webhooks/{webhook_key}` → `ChannelAccount` (gives `tenant_id`) → adapter verifies HMAC → adapter parses to `InboundEvent`s → `webhooks/service.py::ingest_events`. Idempotency via unique `(channel_account_id, external_event_id)` with `ON CONFLICT DO NOTHING`; each event is processed in a savepoint and logged in `webhook_events`. Unauthenticated requests store nothing.
- Outbound messages use the outbox: `delivery.service.queue_message` stores them `queued` in the same transaction; the arq worker (`app/worker.py`) delivers with retries and logs each try in `delivery_attempts`. Automations live in `app/automations/` (confirmations: request text, SIM/NÃO parsing, consent per channel) and never change Core data except through its internal API. Webhooks are rate-limited per URL key in Redis (`app/ratelimit.py`, fails open; off when `REDIS_URL` is empty).
- New channels implement the `ChannelAdapter` protocol (`verify_signature`, `parse`, `send`) (`app/channels/base.py`) and register in `app/channels/registry.py`; accounts of unregistered channels answer 501. Only `generic` exists now.
- Messaging's own internal API (`app/internal/`, `require_service_token`) serves the panel's conversations to the Core: every query filters by the given `tenant_id` (other tenant → 404); staff replies are queued as `staff_reply` with the author in `meta`; `staff_read_at` marks a conversation read for the whole team.
- Channel secrets use the `EncryptedString` column type (Fernet, `ENCRYPTION_KEY`); `migrations/env.py` renders it as `sa.String` so migrations don't import app types.
- Dependencies use `Annotated` aliases (`SessionDep`, `CoreDep`). Tests override `get_core_client` with a fake; `tests/conftest.py` sets env vars before importing `app` because the engine is created at import time.

## Frontend conventions (`frontend/`)

- SPA only, no SSR (ADR 0003). All business rules stay in Django; the frontend never re-implements validation the API owns (e.g. slot availability comes from `/scheduling/availability/`).
- `src/lib/api.ts` is the only HTTP entry point: access token in memory, refresh via the httpOnly cookie with one shared refresh on 401, `X-Tenant-ID` from `src/lib/tenant.tsx`. Never store tokens in localStorage.
- TanStack Query keys start with the tenant id: build them with `useTenantKey(...)` and invalidate with `useInvalidateTenantData()` (`src/lib/tenantQuery.ts`); switching tenant drops cached data, so one company's data can't render under another. Infinite lists use `nextPageParam` and show errors with `describeError` (`src/lib/api.ts`).
- The agenda grid derives its hours and clickable cells from each professional's `WorkingHours` for that weekday minus `TimeOff` (`features/agenda/layout.ts`), mirroring `check_slot`; 08:00–20:00 is only the fallback when nobody works that day. The API still has the final word on every booking.
- Agenda times are shown in `Tenant.timezone` via `src/lib/datetime.ts` (Intl), never the browser's zone; days travel as `YYYY-MM-DD`.
- Copy uses the fixed field-service vocabulary written directly in each screen (técnico, visita, cliente, escritório), with correct gender agreement; there is no per-segment vocabulary layer anymore (ADR 0008). Tenant accent color comes from `Tenant.settings.accent_color` (`src/lib/brand.ts`, hex only).
- Reuse the shared pieces before writing new markup: `EmptyState`, `LoadMore`, `ErrorMessage`, `Spinner` (`components/ui/feedback.tsx`), `Pill`, `ChoiceChips` (filter chips), `SearchField`, `Button asChild` for links styled as buttons; `useUrlFilters` keeps list search/status in the URL; `ROLE_LABELS`/`ROLE_HINTS` live in `src/lib/roles.ts`; date-only values (validity, planned date) use `formatDayShort`.
- UI: Tailwind v4 tokens in `src/index.css` (`paper`, `ink`, `graphite`, `rule`, `brand`...), shadcn-style components in `src/components/ui/` over Radix. oxlint (incl. jsx-a11y and React purity rules) must pass; prefer `key`-based remounts and derived values over setState-in-effect.
- Permission-aware UI: `/me/` returns each membership's `permissions` (`permissions.roles.permissions_for`); use `useTenant().can(code)` to hide what the role can't do, and `RequirePermission` on routes. Never mirror `ROLE_PERMISSIONS` in the frontend. Settings live in `features/settings/` under `/configuracoes` (services, technicians at `/configuracoes/tecnicos` + weekly hours and linked login, time off, team + invitations, company with segment); the public `/convite/:token` page accepts invitations (`useAuth().acceptInvitation`, forwarding `?e=` as `email_proof`); public `/esqueci-senha`, `/redefinir-senha/:token` (`useAuth().resetPassword`) and `/confirmar-email/:token` pages share `features/auth/AuthFrame.tsx` (the confirm page asks anonymous visitors to sign in and comes back via `state.from`, honoured by `RequireAnonymous` in `src/app/guards.tsx`), and `AppShell` shows a resend banner while `me.email_confirmed` is false; weekly hours are saved whole via `PUT /scheduling/professionals/{id}/working-hours/`. Times typed in the business's local time go through `zonedInstant` (`src/lib/datetime.ts`).
- Customers live in `features/customers/` under `/clientes` (search and status filter kept in the URL, detail page with summary, history, data form and LGPD consents). The customer list annotates `last_visit_at` / `next_appointment_at`; appointments accept `ordering=-starts_at` for history. Granting consent always records how it was obtained (`source`). Route guards use `src/components/RequirePermission.tsx`.
- Addresses: `features/customers/AddressSection.tsx` on the customer page, `AddressDialog` for the form, and `AddressPicker` wherever a visit or document picks one (`AddressChoice`: `default` omits the field so the API decides, `none` sends null, `draft` is typed for a customer created in the same form and saved with `useAddressPayload`). Editing an existing document starts from its saved address (explicit), never `default`. The new-visit dialog also offers the customer's open work orders, and the work order page lists its visits and books new ones.
- Quotes and work orders live in `features/documents/` under `/orcamentos` and `/ordens` (shared `DocumentList` with search/status in the URL via `useListParams`, shared `DocumentEditor` for customer + items + discount; totals there are only a preview, the API computes the real ones). Actions follow the API's status machines; a draft is the only editable quote, a closed work order is read-only. `?cliente=<id>` pre-fills the customer (links from the customer page). Both APIs accept `q` (number, customer name, or phone from 4 digits) and return `customer_name`/`customer_phone` plus cross numbers (`work_order_number`, `quote_number`).
- Confirm actions with `useToast()` (`src/components/ui/toast.tsx`); route failures render `src/app/RouteError.tsx`. Below 768px the agenda renders `AgendaList` instead of the grid (`useMediaQuery`). The agenda has a day and a week view (`?visao=semana`, `features/agenda/WeekView.tsx`, weeks start Monday); `?dia=` anchors both. Shortcuts (N, ←/→ by day or week, H, D/S to switch view) are ignored while typing or with a dialog open. When a day has no free slot, the new-appointment dialog offers the earliest one from `GET /scheduling/availability/next/` (`services.next_slot`, up to 60 days ahead).
- `/hoje` (`features/today/TodayPage.tsx`): the technician's phone screen, today's (or tomorrow's, `?dia=amanha`) non-cancelled visits as cards with address, map/call/WhatsApp shortcuts and the field steps (A caminho → Iniciar atendimento → Concluir visita). A membership with `professional_id` sees only its own visits and lands on `/hoje` (`HomeRedirect` in `src/app/guards.tsx`); others land on `/agenda` and pick the technician (`?tecnico=`). "A caminho" is a `wa.me` link with the message ready (`onTheWayMessage`) that also records `en-route`. Below `md` the shell header puts the company and "Sair" on the first row and scrolls the menu horizontally.
- `/conversas/:conversationId?` (`features/conversations/`): list + thread side by side (one at a time on phones), polling (thread 5 s, list 15 s, menu badge 30 s), Enter sends and Shift+Enter breaks the line; outbound bubbles show delivery status and author ("Automático" for automations).
- `/confirmacoes` (office confirmations, `features/agenda/ConfirmationsPage.tsx`), the public `/confirmar/:token` visit page and the public `/orcamento/:token` quote approval page (`features/public/`) work with the signed links. The quote page (`QuotePages.tsx`) puts `approval_url` in the WhatsApp text (`quoteMessage`) and offers "Copiar link"; "Gerar link para o cliente" is the `send` action.
- Copy is pt-BR, sentence case, active voice; errors say what happened and what to do.

## Design docs

Source of truth for design (written in Portuguese):
- `docs/architecture.md` — full architecture, module breakdown, service boundaries, multi-tenancy, LGPD, AI policy, phased roadmap.
- `docs/plano-engenharia.md` — staged engineering plan (CI hygiene, structured logs, domain events, fact/prediction/hypothesis ADR, reports/dashboard, production readiness) with a diagnosis table; follow one stage per commit, update its status table when a stage lands, and ask before the dependencies and owner decisions it flags.
- `docs/adr/` — Architecture Decision Records. `0001` records the hybrid Django + FastAPI decision; `0002` the per-service database, internal API contract and service token; `0003` the React + Vite SPA (vs Next.js); `0004` team invitations by one-time link; `0005` automatic confirmations (Redis, arq, outbox, signed link); `0006` internal chat proxied by the Core; `0007` e-mail sending (outbox in the Core DB, invitation e-mail proof, confirmation, password reset); `0008` the focus on small technical-service companies (single vocabulary, `Tenant.segment`, customer quote approval by link, low-cost WhatsApp via `wa.me` links, reordered roadmap). Record new significant decisions as new numbered ADRs in the same format (Status / Contexto / Decisao / Consequencias / Alternativas).

## Planned architecture

Hybrid, deliberately *not* full microservices:

- **Django Core SaaS** (modular monolith, package `core_saas/`) — source of truth for transactional data: tenants, identity, permissions, CRM, scheduling, quotes, work orders, billing/plans, admin panel, audit, integrations registry.
- **FastAPI Messaging & AI** (separate service, package `messaging_ai/`) — source of truth for conversations, messages, webhook events, automations, AI executions, delivery retries, human handoff, integration logs, AI/consent policies. Channels: WhatsApp, Instagram, internal chat.
- **PostgreSQL** — shared cluster initially, with logical table ownership per service.
- **Redis** — queues, cache, rate limit, locks, idempotency, retries, reminders. Never a source of truth for business data.
- **Frontend** — React + TypeScript + Vite, talking HTTP/JSON to Django.

## Architecture rules (enforce these when writing code)

- **Ownership:** a service must never read/write the other service's tables directly. Cross-service communication only via internal HTTP API, events, or queue. FastAPI must not own clients, schedules, quotes, or work orders — it asks Django.
- **Multi-tenancy:** shared DB, shared schema, `tenant_id` required on every business table; every business query is tenant-scoped. Permissions consider tenant + role + plan.
- **Webhooks never set the tenant.** Tenant is resolved server-side from the configured channel/number/account/token. Webhooks must validate signatures and be idempotent.
- **AI pipeline:** every AI call goes through the policy layer: channel validation → tenant resolution → consent check → tenant policy check → data minimization → provider call → response validation → send/automation/handoff.
- **AI cannot perform critical actions on its own.** E.g. AI may suggest time slots, but the actual booking must be confirmed by Django's `scheduling` module.
- Every AI execution logs provider, model, estimated cost/tokens, and operational outcome.
- **LGPD:** record communication consent, support opt-out, minimize personal data sent to external/AI providers, audit admin access to sensitive data, encrypt external credentials at rest.

Canonical inter-service event names are listed in `docs/architecture.md` (e.g. `message.received`, `ai.response.generated`, `human_handoff.requested`, `appointment.confirmed`, `lead.created_from_conversation`) — reuse them rather than inventing new ones.

## Roadmap phases

1. Django Core + basic FastAPI skeleton + PostgreSQL + simple internal contracts. (done)
2. Redis (queues, rate limit, tasks), automatic confirmations, internal chat, e-mail. (done)
3. Field-service operations (ADR 0008, in progress): customer quote approval by link (done), service address + visits linked to work orders (done), technician's mobile "today's visits" (done), work order closing with photos and customer signature, quote/work-order PDF, recurring maintenance reminders.
4. Plans and billing for tenants (free plan for a solo technician).
5. Official WhatsApp API on a higher plan (cost passed through), optional metered AI, webhook ingestion in the worker, observability. Never use unofficial WhatsApp libraries.
