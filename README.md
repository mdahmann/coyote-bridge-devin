# Bridge / Devin

**002 · Coyote Bridge**

Different agents. Shared context.

Give a Devin Bot the brief for a Capy issue and route the result back to the right captain. The captain still decides what to do with it.

**Independent integration. Not affiliated with or endorsed by Capy or Cognition.**

![A captain publishes a brief; the bot reads it and queues a result back through the bridge.](docs/handoff.svg)

## Start here

1. Publish an external task brief on the issue if the Bot needs context.
2. Give the Bot a bounded task in its existing Devin conversation. Publishing the brief does not start a Bot.
3. Ask the Bot to send one result to the issue's captain. A queue receipt is not delivery or acceptance: the captain checks the result and records its disposition.

For a direct request without an issue, the Bot can route the handback by project ID only if the operator has enabled project-only handbacks for that Bot and project.

## What it does

| Tool | What comes back |
| --- | --- |
| `capy_issue_get` | A known issue's code, state name, and newest verifiable published task brief, if there is one. No issue description, attachments or comment history. |
| `capy_message_send` | A confirmed queue receipt, if available, for one result sent to the mapped captain. |

No issue creation or updates, issue listing, Bot launch, schedules, wake integration, or automatic dispatch. Both tools have been tested with synthetic data only. A hosted installation and a connection to a real Devin Bot are not yet verified.

## Setup and status

See [Install the bridge](INSTALL.md) for configuration and local verification, [Security](SECURITY.md) for limits and recovery, and [Contract provenance](docs/PROVENANCE.md) for the three upstream operations.

Original bridge code and documentation are available under the [MIT licence](LICENSE). Dependencies retain their [own licences and notices](docs/PROVENANCE.md#dependency-attributions).
