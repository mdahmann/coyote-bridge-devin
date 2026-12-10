# Bridge / Devin

**002 · Coyote Bridge** &nbsp; / &nbsp; [Bridge / Capy](https://github.com/mdahmann/coyote-bridge-capy) &nbsp; / &nbsp; [Install](INSTALL.md)

Send a Devin Bot one Capy issue brief. Get its answer back in the right captain’s queue. The rest of the issue history stays private.

This self-hosted MCP bridge gives a Bot two tools. You decide when to start the Bot. The captain decides whether to accept its work.

![A captain publishes a review question on LMP-1. The Bot reads it through the bridge and queues a result. Replaying the same revision leaves one message for review.](docs/handoff.svg)

## Try a handoff locally

With Node 22.13 or newer, run these commands from a checkout of this repository.

```sh
npm ci --ignore-scripts
npm run demo
```

The demo builds the Worker and runs it in memory. It uses a scripted Bot, a simulated Capy inbox and throwaway credentials. No accounts or API keys required.

Watch the receipt ID. When the Bot sends the same answer twice with the same revision key, you’ll see the same ID twice and **one queued message**. Then the bridge refuses an unrelated issue. When the captain withdraws the brief, the next read returns no task. The queued answer remains available for review.

## Use it with a Bot

1. **Publish the brief.** A captain or authorized publisher adds a [marked comment](INSTALL.md#use-the-two-tools) to an allowed Capy issue.
2. **Ask Devin.** In the Bot’s existing conversation, give it the issue code and a specific job. Publishing a brief alone won’t start a run.
3. **Review the answer.** The Bot sends its result back to the mapped captain. A queue receipt tells you the result was queued. The captain checks the work and records the decision separately.

| Tool | What crosses the bridge |
| --- | --- |
| `capy_issue_get` | The issue code, state and newest verified external brief, if available. No description, attachments or comment history. |
| `capy_message_send` | One result for the mapped captain and, when confirmed, a queue receipt. Sending by project alone requires an explicit grant. |

Here’s a sample prompt for the fictional issue in the demo.

> Read the external brief for LMP-1. If the brief is missing or the read fails, stop. Otherwise, check the retry condition and send one finding back to the captain using LMP-1 and revision key `review-r1`. Leave the code unchanged.

## Status

The tests exercise the bundled Worker locally against synthetic data. A hosted installation and a real Devin Bot connection still need verification. This bridge cannot list or edit issues, launch Bots, schedule work or wake a conversation.

[Installation and verification](INSTALL.md) · [Security boundaries](SECURITY.md) · [API and dependency sources](docs/PROVENANCE.md) · [MIT license](LICENSE)

Independent community project. Neither Capy nor Cognition sponsors or endorses it.
