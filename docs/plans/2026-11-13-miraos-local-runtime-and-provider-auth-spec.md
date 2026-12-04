# MiraOS local runtime and provider authorization

## Context

MiraOS is a local fork of MiraOS. The desktop must operate without MiraOS account,
billing, credit, catalog, or managed model-proxy services. Users configure a model
provider directly on the machine and the local agent runs against that provider.

## Product rules

1. The first-launch gate is local. The user creates a local profile with name, email,
   and password. No password or profile request is sent to a remote service.
2. A local profile is only an application-session identity. It is not a MiraOS account,
   does not unlock hosted services, and does not imply billing.
3. A model run is authorized by the runtime's resolved provider client, not by billing,
   credits, subscription, cookie, organization, sandbox, or hosted catalog state.
4. A configured provider is executable when its provider-specific required credentials
   and endpoint are present. For direct HTTP providers this means `api_key` and
   `base_url`; Ollama/local providers may omit the key when their provider policy
   allows it.
5. Missing provider configuration is an actionable local error. It must direct the
   user to configure a provider in MiraOS settings and must never suggest buying
   credits or signing in to MiraOS.
6. Provider credentials remain local in the existing runtime-config ownership path.
   They are never copied into a remote BYOK endpoint by the MiraOS provider flow.
7. The local runtime may make network requests only to an explicitly configured
   provider endpoint or to an integration the user explicitly enables. The normal
   startup, profile, provider-save, and queue paths must not contact MiraOS hosts.

## State ownership

```text
local profile form
  -> Electron main local profile store
  -> safe auth:userUpdated event
  -> renderer RequireAuth gate

provider settings form
  -> Electron/runtime-config writer
  -> runtime:config projection
  -> selected provider/model
  -> local queue admission
  -> runtime resolveModelClientConfig (single authorization owner)
  -> direct provider client
  -> harness/model routing
```

- Electron main owns the local profile store and IPC boundary.
- `runtime-config.json` owns provider/model credentials and defaults.
- `runtime/api-server/src/agent-runtime-config.ts` owns execution authorization and
  direct client construction.
- Renderer catalogs and billing-like UI state are projections; they are not gates.

## Local profile contract

The Electron IPC surface exposes:

- `auth.getUser(): Promise<LocalProfile | null>`
- `auth.createProfile(input): Promise<LocalProfile>`
- `auth.signIn(input): Promise<LocalProfile>`
- `auth.signOut(): Promise<void>`
- `auth.onAuthenticated(listener)`
- `auth.onUserUpdated(listener)`
- `auth.onError(listener)`

`LocalProfile` contains only `id`, `email`, `name`, and optional creation/update
metadata. The password is represented on disk only by a salted verifier. The renderer
never receives the verifier or salt.

## Provider contract

The local provider document uses the existing runtime-config shape:

```json
{
  "providers": {
    "openai_direct": {
      "kind": "openai_compatible",
      "base_url": "https://api.openai.com/v1",
      "api_key": "local-secret"
    }
  },
  "models": {
    "openai_direct/gpt-5.4": {
      "provider": "openai_direct",
      "model": "gpt-5.4"
    }
  },
  "runtime": {
    "default_provider": "openai_direct",
    "default_model": "openai_direct/gpt-5.4",
    "mode": "local"
  }
}
```

Provider save/remove is idempotent. A successful save updates the local runtime
catalog and selects the provider/model without requiring an app restart. Disabling or
removing a provider removes it from default selection and yields a local configuration
error on the next run.

## Failure states

- `profile_missing`: show the local profile form.
- `provider_missing`: show `Configure a provider in MiraOS settings to start chatting.`
- `provider_api_key_missing`: show that the provider API key is missing.
- `provider_base_url_missing`: show that the provider endpoint is missing.
- `provider_request_failed`: show the provider's connectivity/status error without
  translating it into credits, quota, or billing language.

## Explicitly removed dependencies

The local execution path must not require:

- Better Auth cookies or browser sign-in callbacks;
- `MIRAOS_AUTH_BASE_URL`, `MIRAOS_AUTH_SIGN_IN_URL`, backend/control-plane URLs;
- organization or BYO-organization identifiers;
- runtime binding exchange, sandbox IDs, or managed model-proxy keys;
- billing, quota, credits, usage RPCs, or hosted billing links;
- remote org-model-keys or hosted model catalogs.

Hosted marketplace, MiraHub, hosted MCP, and other MiraOS-only features are outside
the local-agent contract and must be hidden or reported unavailable rather than
silently re-authenticated against MiraOS.

## Acceptance scenarios

1. Fresh launch shows local name/email/password form and makes no network request.
2. Creating a local profile unlocks the shell and survives a restart.
3. A valid local provider and model can be selected and a prompt reaches only the
   configured local/mock provider endpoint.
4. Removing the provider prevents the next run with a local provider-configuration
   error before any model request.
5. A zero or missing MiraOS credit balance cannot block a local provider run because
   no billing state is loaded or consulted.
6. No local startup, profile, provider-save, or queue test contacts a MiraOS host.
