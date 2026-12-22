# Plan: SPEC-27 - Streamer Pass

Branch `streamer-pass` from `spec-22b` e247cf3f. Two lanes in one worktree with disjoint files; the contract is written first (`packages/contracts/src/streamer.ts`, `streamer.schemas.ts`). Full checks on GitHub Actions only.

## API
| Route | Access | Notes |
|---|---|---|
| `GET /api/streamers` | public, edge cache 15 s fresh / 120 s stale | `StreamerDirectory`; `PUBLIC_ROUTES` row `streamers`, R2 copy `streamers/latest.json` |
| `GET /api/streamers/avatar/:id` | public | bytes, `Cache-Control: public, max-age=3600`, `nosniff`, `Content-Disposition: inline`, CSP `default-src 'none'`; unknown id 404 |
| `GET /api/me/streamer` | session | `MyStreamer` or `null` |
| `PATCH /api/me/streamer` | session | `myStreamerPatchBody` |
| `PUT /api/me/streamer/avatar` | session | raw image body, at most 80 KB; answers `MyStreamer` |
| `DELETE /api/me/streamer/avatar` | session | answers `MyStreamer` |
| `POST /api/me/streamer/beat` | session | `{nextBeatMs}`; non-streamer -> `forbidden`/`not-streamer`, the client stops |
| `POST /api/streamers/invite/lookup` | public | body `{code}`; limits as gift lookup |
| `POST /api/streamers/invite/claim` | session, verified email | body `{code}`; limits as gift claim |
| `POST /api/checkout` | as now | `product.tier: 'streamer'` optional; the order wire keeps `tier` |

## Lane S (server/, packages/contracts, workers/edge)
- S1 contracts: guard file, `index.ts`/`schemas.ts` exports, `tier` in `productSchema` and the checkout guard, `ProductKey` stays public; the server-only key `pass:streamer` never enters the snapshot; baseline; tests.
- S2 migration `20261223_010000_streamer_pass`: `streamers`, `streamer_avatars`, `streamer_invites`, `orders.tier`, wider `payment_products.key` check if any. Expand-only.
- S3 `server/src/streamers/{store,service,online,invites,subjectData}.ts`, `domain/streamers/*` pure; routes; rate limits; subject data.
- S4 payments: start, processor, refund, products import (`pass:streamer` key), admin product choice.
- S5 `ops streamers:*` commands; edge route `/streamer/<code>` (`workers/edge/src/shareRoute.ts` pattern, noindex) and public route row; tests.

## Lane C (app/, components/, lib/, stores/, messages/, scripts/site)
- C1 `lib/api` adapters (http and sim), hooks `useStreamers`, `useMyStreamer`, beat runtime; directory polled every 60 s with jitter while the chat is visible and the page is not hidden.
- C2 pass card third option, success, perks; C3 account section with crop; C4 chat avatar/tick, tab, card; C5 invite page and certificate; C6 pricing/terms/privacy texts; C7 four languages; C8 unit tests and screenshots at 320/360/375/820/1024/1440.

## Order of release
Mirror first (server with the migration, then the package), owner check, then time2fest.com together with the common package. The product is selected only after the package is out.
