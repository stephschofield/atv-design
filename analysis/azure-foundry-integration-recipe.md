# Azure OpenAI / Foundry via Entra ID — verified integration recipe

> STATUS: ✅ IMPLEMENTED + VERIFIED LIVE. Committed on branch `feat/azure-entra-provider`
> (commit `ad12abf`, 16 files). ATV's `complete()` returns real content from Foundry `gpt-5.4`.

All claims below were verified empirically this session (curl + node against the live
`sschofield-gateway-aoai` Foundry resource, `gpt-5.4` deployment).

## The endpoint (reusing an existing Foundry resource — no new provisioning)
- Resource: `sschofield-gateway-aoai` (AIServices/OpenAI), RG `rg-gateway-aoai`,
  sub `MCAPS-Hybrid-sschofield` (`ba7e3331-…`), region **eastus2**.
- Endpoint: `https://sschofield-gateway-aoai.openai.azure.com/`
- Deployments: **`gpt-5.4`** (text), `gpt-image-2` (image), `sora-2` (video).
- `disableLocalAuth: true` → **API-key auth is OFF** (org policy). Entra only.

## Auth — VERIFIED facts (these dictate the design)
| Attempt | Result |
|---|---|
| `api-key: <entra-token>` header | **401** — Entra token is NOT accepted as an api-key |
| `Authorization: Bearer <entra-token>` + chat/completions | **200** ✅ |
| `Authorization: Bearer <entra-token>` + Responses API (`/openai/responses`) | **200** ✅ (needs api-version ≥ 2025-03-01-preview) |
| `openai-chat` wire baseUrl trick (`{ep}/openai/deployments/{d}?api-version=…`) | **BROKEN** — OpenAI SDK appends `/chat/completions` AFTER the query → `…?api-version=X/chat/completions` |
| pi-ai `azure-openai-responses` + `AzureOpenAI` SDK, placeholder `apiKey` + `Authorization: Bearer` in `defaultHeaders`, api-version `2025-04-01-preview` | **200** ✅ returns "DUAL-OK" from gpt-5.4 |

**Conclusion:** route through pi-ai's native **`azure-openai-responses`** provider (uses the
`AzureOpenAI` SDK which builds Azure URLs correctly). Inject the Entra bearer via
`httpHeaders.Authorization = 'Bearer <token>'` (pi-ai merges `options.headers` into the SDK's
`defaultHeaders`). Pass a non-empty placeholder `apiKey` so pi-ai's `createClient` doesn't throw.
pi-ai's Azure provider does NOT support `azureADTokenProvider`, so the header-injection route is the
no-fork path.

- Entra token: `az account get-access-token --resource https://cognitiveservices.azure.com`
  (or `@azure/identity` `getToken('https://cognitiveservices.azure.com/.default')`); lifetime ~60–90min.
- Refresh: per-turn `getApiKey` hook → `AzureEntraTokenStore.getValidAccessToken()` (5-min skew buffer,
  single-flight). DONE + tested (`packages/providers/src/azure/token-store.ts`, 9 tests green).

## Wiring still to do
1. `packages/shared/src/config.ts`: add `'azure-openai-responses'` to `WireApiSchema`;
   add `AZURE_OPENAI_PROVIDER_ID = 'azure-openai'`.
2. `packages/providers/src/index.ts`: in `synthesizeWireModel`, map
   `wire === 'azure-openai-responses' → api: 'azure-openai-responses'`; ensure deployment +
   api-version reach pi-ai. pi-ai reads `AZURE_OPENAI_API_VERSION` / `AZURE_OPENAI_DEPLOYMENT_NAME_MAP`
   from env OR `options.azureApiVersion`/`azureDeploymentName`. Simplest: desktop sets
   `process.env.AZURE_OPENAI_API_VERSION='2025-04-01-preview'` before the call; deployment name = modelId.
   Base URL = resource endpoint (`https://sschofield-gateway-aoai.openai.azure.com`).
3. `apps/desktop/src/main/resolve-api-key.ts`: add `getAzureAccessToken` dep + `AZURE_OPENAI_PROVIDER_ID`
   branch (returns the Entra token, which becomes the placeholder-overriding Bearer via httpHeaders).
4. `apps/desktop/src/main/index.ts`: add Azure id to `providerUsesDynamicBearer`; add
   `getAzureAccessToken: () => getAzureTokenStore().getValidAccessToken()` to deps; set the
   `Authorization: Bearer` header for the Azure provider at request assembly.
5. `apps/desktop/src/main/azure-identity-ipc.ts` (NEW): `getAzureTokenStore()` whose `getToken`
   uses `@azure/identity`. Add `@azure/identity` to `apps/desktop/package.json`.

## NOTE on the cleanest header path
Because the bearer must land in `httpHeaders.Authorization` (not as the apiKey), the Azure provider
is slightly different from Codex/Copilot (which return the token AS the apiKey). Two options:
- (A) return the Entra token from `getApiKey` AND have the request assembler copy it into
  `httpHeaders.Authorization = 'Bearer ' + token` when provider is azure-openai. Keeps one token source.
- (B) keep apiKey as a static placeholder and resolve the bearer purely in httpHeaders via the token store.
Option (A) reuses the existing dynamic-bearer plumbing best.

## FINAL implementation (as shipped in commit ad12abf)
Went with a hybrid of (A): the Entra token flows through the existing dynamic-bearer `getApiKey` path
(so it arrives as `apiKey` in the providers `complete()` shim), and the shim moves it into
`piOpts.headers.Authorization = 'Bearer <token>'` when `wire === 'azure-openai-responses'`. The
placeholder api-key still goes to the AzureOpenAI SDK but Azure ignores it when a valid Bearer is present.

Two surprises caught only by testing against the live endpoint (not in the static investigation):
1. **api-version = `preview`, NOT a dated version.** pi-ai's `normalizeAzureBaseUrl` forces the path to
   `/openai/v1`, and that path returns 400 "API version not supported" for dated versions like
   `2025-04-01-preview`. Only `api-version=preview` (or none) works on `/openai/v1`. Set
   `AZURE_OPENAI_DEFAULT_API_VERSION = 'preview'`.
2. **Token rotation mid-session is real.** Entra tokens for this resource rotate ~hourly; a stale token
   gives 401. The per-turn `getApiKey` + `AzureEntraTokenStore` (5-min skew) handles this — confirmed by
   a 401 on an old token followed by a 200 after refresh.

Auth via `@azure/identity` `AzureCliCredential` (the developer's `az login`) — zero app registration,
no interactive flow inside Electron. Future credentials (managed identity, device code) can chain in via
the `ChainedTokenCredential` already in `azure-identity-ipc.ts`.

## Reusing this for the gpt-image-2 / sora-2 deployments
The same resource has `gpt-image-2` (image) and `sora-2` (video). `gpt-image-2` could back ATV's
`generate_image_asset` tool via the Entra path — a follow-up, not done here.

## What is NOT yet done (follow-ups)
- **Settings UI**: no onboarding card to enter the Azure endpoint + select a deployment. Today the
  provider works when a `ProviderEntry` with `wire: 'azure-openai-responses'`, `id: 'azure-openai'`, and
  `baseUrl` = the resource endpoint is present in config. A Settings form (endpoint + `az login` status +
  deployment hint) is the natural next step.
- **Full Electron-launch E2E** of a real design generation through the UI (the providers-layer loop is
  proven; the desktop build + UI seed is the remaining verification).

