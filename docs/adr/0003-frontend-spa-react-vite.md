# ADR 0003: Frontend como SPA em React + Vite

## Status

Aceito. O vocabulário por nicho (`terms.ts`) foi retirado pela [ADR 0008](0008-foco-em-servicos-tecnicos.md): as telas usam um vocabulário só, de serviços técnicos.

## Contexto

O frontend inicial e o painel de uso diario da recepcao e da equipe (agenda, clientes, orcamentos, ordens de servico), todo atras de login. O Django Core e a fonte da verdade e ja expoe uma API JSON com autenticacao JWT pensada para SPA: access token em memoria e refresh token em cookie httpOnly do proprio Django (`/api/v1/auth/`).

Foi avaliado usar Next.js em vez de React + Vite.

O produto e multi-nicho (barbearias, clinicas, saloes, oficinas, escolas...): o visual precisa ser neutro, com cor de destaque por empresa e vocabulario por nicho.

## Decisao

- O painel e uma SPA em React + TypeScript + Vite, em `frontend/`, servida como arquivos estaticos. Nenhum servidor Node em producao.
- Em desenvolvimento, o Vite faz proxy de `/api` para o Django, para SPA e API compartilharem a origem e o cookie de refresh funcionar sem CORS.
- Bibliotecas: React Router, TanStack Query, React Hook Form + Zod, Tailwind CSS, componentes no padrao shadcn/ui sobre Radix UI, Lucide, date-fns; testes com Vitest + Testing Library; lint com oxlint (inclui regras jsx-a11y).
- Multi-nicho: vocabulario por nicho em `src/lib/terms.ts` e cor da empresa via `Tenant.settings.accent_color`.
- Paginas publicas futuras (site de marketing, agendamento online pelo cliente final), onde SEO e renderizacao no servidor importam, serao avaliadas como projeto separado (Next.js ou similar) consumindo a mesma API, sem mudar o painel.

## Consequencias Positivas

- Nenhum runtime novo para operar alem de Django e FastAPI (coerente com o ADR 0001).
- A autenticacao JWT ja construida e usada como esta.
- Toda regra de negocio continua no Django; o frontend nao vira uma terceira camada de backend.
- Build e deploy simples (CDN, Nginx ou o proprio Django).

## Consequencias Negativas

- Sem SSR: a primeira carga baixa o bundle do app (irrelevante para um painel usado o dia todo).
- Paginas publicas com SEO exigirao outro projeto quando forem necessarias.

## Alternativas Consideradas

### Next.js para o painel

Vantagem:

- SSR/SSG, roteamento por arquivos, bom para paginas publicas.

Desvantagem:

- Mais um servidor Node em producao.
- SSR com o JWT atual exigiria repassar credenciais do usuario ao Django pelo servidor Next (cookies no dominio do Next, CSRF), redesenhando a autenticacao.
- Server Actions e rotas de API incentivam duplicar regras fora do Django.

### React Router em modo framework (antigo Remix)

Vantagem:

- Comeca como SPA e permite ligar SSR por rota depois.

Desvantagem:

- Traz parte da complexidade de framework sem necessidade imediata. Reavaliar se a pagina publica de agendamento for priorizada.
