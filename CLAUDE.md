# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

AtendePro is a multi-tenant B2B SaaS for service businesses (initially barbershops; later clinics, salons, workshops, schools, etc.). Phase 1 is in progress: the Django Core exists in `core_saas/` (foundation + `crm` + `scheduling`); the FastAPI service and the frontend do not exist yet.

## Commands

Postgres runs via Docker Compose at the repo root. Python deps are managed with `uv` (Python 3.12, Django 5.2 LTS). Run Django/pytest/ruff commands from `core_saas/`, which needs a `.env` (copy `.env.example` and set `DJANGO_SECRET_KEY`).

```bash
docker compose up -d --wait                         # from repo root: start Postgres
uv sync                                             # install deps
uv run python manage.py migrate
uv run python manage.py runserver
uv run python manage.py createsuperuser             # internal admin at /admin/
uv run pytest                                       # all tests (needs Postgres running)
uv run pytest tenants/tests.py::test_member_reads_current_tenant   # single test
uv run ruff check . && uv run ruff format .
uv run python manage.py makemigrations --check --dry-run
```

## Django Core conventions (`core_saas/`)

- Apps live directly under `core_saas/` (`tenants`, `identity`, `permissions`, `audit`, `crm`, `scheduling`, plus `common` for shared bases); `config/` holds settings/urls. Settings are a single env-driven `config/settings.py`. Remaining domain apps from `docs/architecture.md` (quotes, work_orders, billing, integrations) are added as needed, not pre-created empty. Each app exposes `api.py` (serializers + views) and `urls.py`, mounted at `/api/v1/<app>/`.
- Every model inherits `common.models.BaseModel` (UUID pk, timestamps). Business tables inherit `TenantScopedModel` (mandatory `tenant` FK, `.for_tenant()` queryset). Its default manager is deliberately unscoped, so request-facing code must scope explicitly.
- Tenant APIs: the client sends `X-Tenant-ID`; `permissions.drf.IsTenantMember` accepts it only if the user has an active `Membership` in an active tenant, then sets `request.tenant` / `request.membership`. Viewsets over tenant data use `common.views.TenantScopedMixin` (listed **first** in bases), which filters querysets and sets `tenant` on create; non-queryset tenant views use `TenantAPIMixin`. Serializers must never expose `tenant` as writable, and every writable FK/M2M to a tenant-scoped model must use `common.serializers.TenantPrimaryKeyRelatedField` (a plain `PrimaryKeyRelatedField` would accept another tenant's IDs). Read UUID query params with `common.views.uuid_param` (400 instead of 500).
- Authorization: each tenant view declares `tenant_permissions = {"read": "<module>.view", "write": "<module>.manage"}`; role → permission codes live in `permissions/roles.py` (`owner`/`admin`/`staff`, fixed in code for now). New modules add their codes there.
- `User` (in `identity`) logs in by e-mail and is global; tenant access is only through `Membership`. `is_staff`/`is_superuser` mean the internal SaaS team (Django admin = `admin_panel` for now), never a tenant's employees.
- Domain code may raise Django's `ValidationError`; `common.exceptions.exception_handler` turns it into a DRF 400.
- Rows referenced by history (customers, services, professionals, appointments) are never deleted via API: deactivate or cancel instead.
- Scheduling: `scheduling/services.py::check_slot` is the only place that decides whether a booking fits (active pro/service, pro offers service, inside working hours in the tenant's `timezone`, no time off, no overlap). A Postgres `ExclusionConstraint` (btree_gist) is the race-proof backstop; wrap appointment writes in `booking_conflict_guard()`. `ends_at` and `price` are computed server-side. Status changes go through `Appointment.transition_to` and are audited.
- CRM: phones are stored as digits with country code (`crm.models.normalize_phone`, BR numbers get `55`) so Messaging can match WhatsApp numbers; unique per tenant. Communication consent is one row per customer+channel, with history in the audit log.
- Record critical events with `audit.services.record(action, target=..., changes=..., request=...)`; `AuditLog` is read-only in the admin.
- API is versioned under `/api/v1/`.
- Auth (`identity/auth.py`, simplejwt): `POST auth/login/` returns `{"access"}` (15 min; SPA keeps it in memory, sends `Authorization: Bearer`) and sets the refresh token **only** as an httpOnly cookie scoped to `/api/v1/auth/`; `auth/refresh/` rotates it (old one blacklisted), `auth/logout/` blacklists it. The SPA must call with `credentials: "include"` and refresh on page load / on 401. Login is throttled (`auth_login` scope) and audited, including failures. Session auth and `/api-auth/` exist only when `DEBUG` (browsable API). CORS origins come from `DJANGO_CORS_ALLOWED_ORIGINS`; `X-Tenant-ID` is an allowed header.
- Every change to tenant isolation needs a test proving cross-tenant access fails (see `tenants/tests.py`).

## Design docs

Source of truth for design (written in Portuguese):
- `docs/architecture.md` — full architecture, module breakdown, service boundaries, multi-tenancy, LGPD, AI policy, phased roadmap.
- `docs/adr/` — Architecture Decision Records. `0001` records the hybrid Django + FastAPI decision. Record new significant decisions as new numbered ADRs in the same format (Status / Contexto / Decisao / Consequencias / Alternativas).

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

1. Django Core + basic FastAPI skeleton + PostgreSQL + simple internal contracts.
2. Redis (queues, rate limit, tasks), automatic confirmations, internal chat, integration logs.
3. Real WhatsApp/Instagram integration, per-tenant AI policies, human handoff.
4. Recurring billing, advanced observability, optionally split FastAPI's database; extract new services only on real need.
