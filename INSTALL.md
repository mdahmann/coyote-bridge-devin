# Install Bridge / Devin

Start with a local build and synthetic smoke. A hosted install and a real Bot connection have not been verified.

```sh
npm ci
npm test
npm run build
npm run smoke
shasum -a 256 -c MANIFEST.sha256
```

Use Node 22.13 or newer. The smoke makes loopback HTTP requests to the built Worker, replaces its upstream fetch with an in-memory fixture, and generates throwaway credentials. It does not use Wrangler, Cloudflare, Capy, or Devin accounts.

If you copy the built Worker, keep `dist/LICENSE`, `dist/THIRD_PARTY_NOTICES.txt` and `dist/worker.js.LEGAL.txt` alongside it.

## Configure a new installation

For a separately approved installation, copy `wrangler.example.jsonc` to an ignored `wrangler.jsonc`. Use a unique Worker name and rate-limit namespace within the account; build `dist/worker.js` first. Keep previews disabled. Choose an operator-controlled HTTPS ingress that supports server-to-server bearer auth and has a public-edge rate limit. The example does not open a hostname.

Supply these bindings through the operator's secret store, not in the repository or a Bot prompt:

| Binding | Contents |
| --- | --- |
| `BRIDGE_POLICY` | Operator JSON with the shape in `policy.example.json`. Replace all invented IDs and route data. |
| `BRIDGE_CAPY_API_KEY` | A dedicated Capy service key, limited to the explicitly authorized projects and the minimum access needed to read issues and queue messages. Never give it to Devin. |
| `BRIDGE_BOT_<NAME>_SHA256` | One lowercase SHA-256 hex digest per Bot, from a distinct 32-byte random value encoded as unpadded base64url. Give the original token only to that Bot's connector. |
| `BRIDGE_RATE_LIMIT` | The platform rate-limiter binding from the example. Missing or malformed limiter results fail closed. |

Clients have stable, unique IDs, unique digest binding names and digest values, individual UTC `expiresAt` times, and a `revoked` switch. Each route maps one project to one distinct captain thread and lists permitted publisher users and issues. Each Bot's `grants` separately gives the project ID, issue-code allowance and `allowProjectHandback` boolean. An issue must be allowed by both the route and the Bot's grant, must not be in `deniedIssues`, and must belong to the project according to Capy. Use uppercase codes; `[]` allows no issues and `"*"` leaves that side of the intersection unrestricted. Keep `allowProjectHandback` false unless the Bot specifically needs to send results without a verified issue. Policy grants access, not assignment. No additional tools are installable through policy.

On a separately approved private instance, verify the configured destinations in Capy before connecting any Bot. Attach the instance's HTTPS `/mcp` endpoint as a remote MCP connection in that Bot's existing Devin settings, with `Authorization: Bearer <bot-token>`. If the client cannot supply a per-Bot bearer header, stop: do not put the token in the URL or reuse a shared credential. Stateless Streamable HTTP MCP is supported by the adapter; a real Devin client install is not verified for this candidate.

## Use the two tools

Set a fresh brief on the issue as a new comment written by its mapped captain or a configured publisher. Use these exact marker lines around the brief:

```text
[External task brief v1]
Check the lantern bulb and send back the test result.
[/External task brief v1]
```

Replace a brief by publishing a new marked comment; withdraw by publishing a new one with `[Withdrawn]` as its entire inner text. Do not edit or delete a previous brief. If the bridge refuses an ambiguous, stale, malformed or unverifiable latest record, publish a fresh one after checking the issue. A missing brief is not a new assignment.

Ask the Bot separately, in the provider, to read a known issue with `capy_issue_get`. To return work, send `capy_message_send` exactly one of `code` or an explicitly enabled `projectId`, plus the result `text` and a stable `clientKey` for that revision. `threadId`, when present, must match the configured route; `delivery` is always `queue`. For an issue handback, the bridge labels the result with the verified issue code. Retry only the same revision with the same `clientKey`, client ID, service principal and issue or direct-project route. Do not switch selectors during a retry. Give materially revised work a new key.

For `receipt_unconfirmed`, reconcile with the captain before retrying. A retry uses the same key, never a new one. `queued: true` confirms only the upstream queue receipt; `acceptance: "not_confirmed"` is not a rejection or proof of delivery. The captain verifies and records acceptance separately.
