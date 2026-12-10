# Contract provenance

The bridge uses only these documented Capy API operations. It does not include generated API descriptions, schemas, generated client code or a general-purpose API registry.

| Public documentation | How this bridge uses it |
| --- | --- |
| [Get issue](https://docs.capy.ai/api-reference/issues/get-issue) | Checks the returned issue's own code and project; exposes only code and state name. |
| [Issue comment collection](https://docs.capy.ai/api-reference/issues/list-issue-comments) | Evaluates publisher, timestamps and marked text internally. The published response is unpaginated. Optional cursor and truncation handling is defensive; it does not imply Capy currently returns these fields. |
| [Thread handback](https://docs.capy.ai/api-reference/messages/send-message) | Sends explicit `queue` delivery and a scoped idempotency key. Requires a documented admit receipt or a compatible receipt with explicit queued status. No other delivery mode is used. |

The wire adapter is a small, locally validated interpretation of these interface facts and verified with invented fixtures. It is not a complete Capy API model. The MCP server and core libraries are declared Apache-2.0 and retain MIT terms for earlier contributions as described in the packages' licence files. Zod is MIT. The build retains the runtime licence notices. esbuild and its platform binaries are MIT build tools and are not included in the Worker. The lockfile pins dependency versions and integrity.
