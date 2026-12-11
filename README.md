# Bridge / Devin

**002 · Coyote Bridge** · [Bridge / Capy](https://github.com/withcoyote/capy-mcp-bridge)

Give a Devin Bot a scoped Capy issue brief and route its result back to the right captain. Self-hosted MCP, two tools, no broad issue-history access.

![A captain publishes a brief, a Devin Bot reads it on request through Bridge / Devin, and a result is queued for captain review.](docs/handoff.svg)

## Try a handoff locally

Node.js 22.13+; no accounts or API keys needed.

```sh
git clone https://github.com/withcoyote/devin-mcp-bridge.git
cd devin-mcp-bridge
npm ci --ignore-scripts
npm run demo
```

The real bundled Worker runs against a simulated Bot and inbox. Repeat a result with the same revision key: one queued message, not two. The demo also checks an unrelated issue and a withdrawn brief.

## How it works

| Tool | Purpose |
| --- | --- |
| `capy_issue_get` | Read a known issue's code, state and latest verified external brief. |
| `capy_message_send` | Queue a result to the mapped captain; a queue receipt is not acceptance. |

Publish a marked brief on an allowed issue, ask the Bot to read it, then review the returned result. Publishing a brief does not launch Devin.

> Read the external brief for LMP-1. If it is missing or invalid, stop. Otherwise, answer it and queue one result using revision key review-r1. Leave the code unchanged.

## Install

Follow [INSTALL.md](INSTALL.md) to configure your own Worker, restricted Capy key, per-Bot credentials and routes. Run `npm run verify` to check the tracked source, tests, build, loopback smoke test and demo.

## For agents

Read [AGENTS.md](AGENTS.md) for the handoff protocol and safety boundaries. No issue listing or editing, automatic Bot dispatch or wake-ups. Per-Bot grants control issue access; project-only handback requires separate opt-in.

## Status

This is a source-only release. Local synthetic tests and the demo cover the bundled Worker. A hosted installation and a connection to a real Devin Bot have not been verified.

[Security](SECURITY.md) · [API and dependency provenance](docs/PROVENANCE.md) · [MIT license](LICENSE)

Independent community project; not affiliated with or endorsed by Capy or Cognition.

Made by Miles Dahmann · [Coyote Labs](https://withcoyote.com)
