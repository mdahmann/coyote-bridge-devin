# Contract provenance

The bridge uses only these documented Capy API operations. It does not include generated API descriptions, schemas, generated client code or a general-purpose API registry.

| Public documentation | How this bridge uses it |
| --- | --- |
| [Get issue](https://docs.capy.ai/api-reference/issues/get-issue) | Checks the returned issue's own code and project; exposes only code and state name. |
| [Issue comment collection](https://docs.capy.ai/api-reference/issues/list-issue-comments) | Evaluates publisher, timestamps and marked text internally. The published response is unpaginated. Optional cursor and truncation handling is defensive; it does not imply Capy currently returns these fields. |
| [Thread handback](https://docs.capy.ai/api-reference/messages/send-message) | Sends explicit `queue` delivery and a scoped idempotency key. Requires a documented admit receipt or a compatible receipt with explicit queued status. No other delivery mode is used. |

The wire adapter is a small, locally validated interpretation of these interface facts and verified with invented fixtures. It is not a complete Capy API model. The MCP server and core libraries are declared Apache-2.0 and retain MIT terms for earlier contributions as described in the packages' licence files. Zod is MIT. The build retains the runtime licence notices. esbuild and its platform binaries are MIT build tools and are not included in the Worker. The lockfile pins dependency versions and integrity.

## Dependency attributions

The pinned npm tarballs for the runtime dependencies and the build dependencies used on the verification host contain these attribution files. No standalone `NOTICE`, `COPYRIGHT`, attribution or third-party notice file was present in those tarballs.

| Package | Upstream attribution file | Candidate treatment |
| --- | --- | --- |
| `@modelcontextprotocol/server@2.4.0` | `LICENSE` | Full text retained in `dist/THIRD_PARTY_NOTICES.txt` |
| `@modelcontextprotocol/core@2.4.0` | `LICENSE` | Full text retained in `dist/THIRD_PARTY_NOTICES.txt` |
| `zod@4.6.7` | `LICENSE` | Full text and copyright retained in `dist/THIRD_PARTY_NOTICES.txt` |
| `esbuild@0.25.12` | `LICENSE.md` | Build only; ships in the installed npm package, not in the Worker |
| `@esbuild/darwin-x64@0.25.12` | None in this platform tarball; declared MIT | Build only; not in the Worker |

The bundle also retains dependency banners in `dist/worker.js.LEGAL.txt`. The [MIT licence](../LICENSE) applies to original bridge code and documentation only; it does not replace the terms for third-party dependencies. The build copies it to `dist/LICENSE`.
