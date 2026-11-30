# Fake Creem (SPEC-17 AC-44)

Stands in for Creem (merchant of record) in tests and the load run. `node:http` and `node:crypto` only, no dependencies.
Not in `docker-compose.yml`: the test or the runner starts it. Facts come from
`docs/research_notes/payments-mor/2026-11-30-creem-api-spec17.md`; the archived-product answer (400) is an assumption (not documented).

- In tests: `const { url, close } = await startFakeCreem({ port: 0, apiKey, webhookSecret, webhookUrl })` from `fakes/creem/server.mjs`.
  Defaults: key `creem_test_fake_api_key`, secret `whsec_fake_webhook_secret`, product `prod_fake_pass` ($7 USD, one-time, tax inclusive).
- By hand: `node fakes/creem/server.mjs --port 4700 [--webhook-url http://127.0.0.1:PORT/api/webhooks/creem]`.
- The server points `CREEM_API_BASE` at `url` (test class only); the client adds `/v1`.
- Self-test: `node --test fakes/creem/selftest.mjs`.

REST (header `x-api-key`; missing 401, wrong 403; errors `{trace_id,status,error,message[],timestamp}`):
`POST /v1/checkouts`, `GET /v1/checkouts?checkout_id=`, `GET /v1/products/{id}`, `GET /v1/transactions?transaction_id=`,
`GET /v1/transactions/search` (`order_id, customer_id, product_id, status, created_after, created_before, page_number, page_size`),
`POST /v1/refunds` (full refund of `transaction_id`).

Hosted page: `GET /pay/<checkout id>`; `POST /pay/<id>` (form `card`, `email`). Cards: `4111 1111 1111 1111` pays; `4507 9900 0000 0028`
declined, `...0010` insufficient funds, `...0044` wrong CVC (no event). A paid checkout creates customer, order, transaction, sends
`checkout.completed` and redirects (302) to `success_url` with `checkout_id, order_id, customer_id, product_id, request_id, signature`
(`sha256` hex of `k=v|...|salt=<api key>`, URL order, empty skipped; knob `requestIdFirst` puts `request_id` first).

Webhooks: compact JSON `{id, eventType, created_at, object}`, header `creem-signature` = HMAC-SHA256 hex of the exact bytes with the
webhook secret. Non-2xx or timeout retries after 30 s, 5 min, 30 min, 6 h (5 attempts, same `evt_` id), divided by `timeScale`.

Control (`POST`, JSON; fake only):
- `/_control/creem` knobs: `down`, `slowMs`, `status429`, `refundMode` (`succeeded|pending|failed|down`), `timeScale`, `webhookUrl`,
  `reorder` (hold events, release in reverse when cleared), `duplicate` (send each first delivery twice), `requestIdFirst`,
  `product` (`{currency, status, price}` patch of the seeded product, e.g. EUR or archived).
- `/_control/creem/pay {checkoutId | orderId, card?, email?}` (`orderId` = the checkout's `request_id` / `metadata.orderId`), `/dispute {transactionId}`, `/resend {eventId}` (new id), `/redeliver {eventId}`
  (same id and bytes), `/refund-dashboard {transactionId}`, `/refund-settle {refundId?}` (pending refund succeeds, emits `refund.created`),
  `/expire {checkoutId}`.
- `GET /_control/requests`: last 100 requests and webhook attempts (e-mail values redacted); `POST /_control/reset`.

`fixtures/checkout-completed.synthetic.json` is a synthetic body in the one-time shape (not a capture of a real delivery). The real Test Mode
sample from `creem listen` (AC-44) is added by phase G as `fixtures/real-*.json`.

## Products (Test Mode, created 30.11)

Real Test Mode ids: pass $7 `prod_ek2hyE2V7tIFN3DwfQEOw` (`external_id` t2f-pass-2026-27), spare $5 `prod_3ZdeM3OP6QWfgyHlZY9j5y` (t2f-pass-2026-27-spare-500); USD, onetime, tax inclusive, digital-goods-service. When **creating** a one-time product the API rejects `billing_period: "once"` together with `billing_type: "onetime"` — send `billing_type` only. Our server never creates products and never reads `billing_period`; the fake may still echo `billing_period` in product objects of responses.
