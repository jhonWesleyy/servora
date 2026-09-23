# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project status

AtendePro is a multi-tenant B2B SaaS for service businesses (initially barbershops; later clinics, salons, workshops, schools, etc.). The repository currently contains **only design documentation** — no application code, build tooling, or tests exist yet. There are no build/lint/test commands to run. When scaffolding code, follow the decisions in `docs/` and update this file with the real commands once they exist.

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
