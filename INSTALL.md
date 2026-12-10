# Install Bridge / Devin

## Local verification

Use Node 22.13 or newer. Clone the canonical repository, install the locked packages and run the checks. If you already have a checkout, run the last two commands from its root.

```sh
git clone https://github.com/withcoyote/devin-mcp-bridge.git
cd devin-mcp-bridge
npm ci --ignore-scripts
npm run verify
```

This checks the exact list and SHA-256 hashes of tracked files, runs the regression tests, builds the Worker, tests it over loopback HTTP and runs the [demo](README.md#try-a-handoff-locally). Only the loopback test opens a local port. Both exercises replace upstream calls with in-memory fixtures and use temporary credentials. Neither requires access to a provider account.

From a source archive without Git metadata, use `shasum -a 256 -c MANIFEST.sha256`, then run `npm ci --ignore-scripts`, `npm test`, `npm run demo` and `npm run smoke` in that order. The demo builds the Worker used by the smoke test.

When contributing changes, review and stage new files first, run `npm run manifest`, inspect the manifest diff, then run `npm run verify`. The manifest checks consistency with the checkout. It does not authenticate the person who published it.

If you copy the built Worker, keep `dist/LICENSE`, `dist/THIRD_PARTY_NOTICES.txt` and `dist/worker.js.LEGAL.txt` alongside it.

## Configure a new installation

Copy `wrangler.example.jsonc` to an ignored `wrangler.jsonc`. Use a unique Worker name and rate-limit namespace within the account. Build `dist/worker.js` first. Keep previews disabled. Choose an operator-controlled HTTPS ingress that supports server-to-server bearer auth and has a public-edge rate limit. The example does not open a hostname.

Supply these bindings through the operator's secret store, not in the repository or a Bot prompt:

| Binding | Contents |
| --- | --- |
| `BRIDGE_POLICY` | Operator JSON with the shape in `policy.example.json`. Replace all invented IDs and route data. |
| `BRIDGE_CAPY_API_KEY` | A dedicated Capy service key, limited to the explicitly authorized projects and the minimum access needed to read issues and queue messages. Never give it to Devin. |
| `BRIDGE_BOT_<NAME>_SHA256` | One lowercase SHA-256 hex digest per Bot, from a distinct 32-byte random value encoded as unpadded base64url. Give the original token only to that Bot's connector. |
| `BRIDGE_RATE_LIMIT` | The platform rate-limiter binding from the example. Missing or malformed limiter results fail closed. |

The example intentionally sets `revoked` to `true`. Keep it that way until you have verified the destination, selected a short future expiry and stored the digest. Hash the **43-character token string** as UTF-8, without a newline or the `Bearer ` prefix. Hashing the raw random bytes produces a different digest. Set `revoked` to `false` only for the Bot you are enabling.

Clients have stable, unique IDs, unique digest binding names and digest values, individual UTC `expiresAt` times, and a `revoked` switch. Each route maps one project to one distinct captain thread and lists permitted publisher users and issues. Each Bot's `grants` separately gives the project ID, issue-code allowance and `allowProjectHandback` boolean. An issue must be allowed by both the route and the Bot's grant, must not be in `deniedIssues`, and must belong to the project according to Capy. Use uppercase codes. `[]` allows no issues and `"*"` leaves that side of the intersection unrestricted. Keep `allowProjectHandback` false unless the Bot specifically needs to send results without a verified issue. Policy grants access, not assignment. No additional tools are installable through policy.

On the private instance, verify the configured destinations in Capy before connecting any Bot. Attach the instance's HTTPS `/mcp` endpoint as a remote MCP connection in that Bot's existing Devin settings, with `Authorization: Bearer <bot-token>`. If the client cannot supply a per-Bot bearer header, stop. Do not put the token in the URL or reuse a shared credential. Stateless Streamable HTTP MCP is supported by the adapter. A real Devin client installation still needs verification.

## Use the two tools

Set a fresh brief on the issue as a new comment written by its mapped captain or a configured publisher. Use the opening and closing markers shown below.

```text
[External task brief v1]
The limit is 3 attempts. Does attempts > 3 block a fourth try?
[/External task brief v1]
```

Replace a brief with a new marked comment. To withdraw it, publish a new marked comment with `[Withdrawn]` as its entire inner text. Do not edit or delete a previous brief. If the bridge refuses an ambiguous, stale, malformed or unverifiable latest record, publish a fresh one after checking the issue. A missing brief is not a new assignment.

Ask the Bot separately, in the provider, to read a known issue with `capy_issue_get`. To return work, send `capy_message_send` exactly one of `code` or an explicitly enabled `projectId`, plus the result `text` and a stable `clientKey` for that revision. `threadId`, when present, must match the configured route. `delivery` is always `queue`. For an issue handback, the bridge labels the result with the verified issue code. Retry only the same revision with the same `clientKey`, client ID, service principal and issue or direct-project route. Do not switch selectors during a retry. Give materially revised work a new key.

For `receipt_unconfirmed`, check with the captain before retrying. A retry uses the same key. `queued: true` confirms only the upstream queue receipt. If `deduped` is absent, the upstream service did not report whether this was a repeat. The captain verifies delivery and records acceptance separately.

## First hosted check

A hosted connection remains unverified. For a first test, isolate one temporary Bot, one test project and one synthetic issue. Use a short-lived credential, a single allowed issue code on both the route and the Bot grant and no project-only handback. Avoid production secrets and customer data.

1. Confirm the captain destination independently. Confirm an expired credential gets HTTP 401 and an out-of-scope issue returns `issue_not_permitted`.
2. Publish the example brief. From the authorized Bot, list the two tools and read the issue. Check that an unrelated comment stays private.
3. Send one answer, then repeat the same request with the same revision key. Verify the receipt ID and check the actual captain inbox for exactly one result. Have the captain record a review decision separately.
4. Withdraw the brief and confirm the next read returns `brief: null`. Revoke the Bot, remove its digest and verify that its token now gets HTTP 401.
5. Disconnect the temporary Bot and remove the test route, Worker and service key. Keep only a redacted test record. A failed or ambiguous result needs investigation before wider use.
