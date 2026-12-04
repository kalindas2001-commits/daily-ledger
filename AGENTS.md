# Architecture rules
- Keep Team member detail pages under the authenticated Team routes and load member information through tenant-scoped admin APIs, so links cannot expose another tenant's profile.
- Money Capture uses owner-only evidence and server-controlled import/decision RPCs with row locks and unique posting links; browser extraction produces untrusted candidates, never direct ledger writes.
- Capture adapters and document readers are isolated under src/lib/capture; versioned deterministic parsing works without AI credits and unfamiliar financial treatments remain review-only.
- Money Capture screens use separate import and review components under authenticated /capture; decisions require explicit confirmation and completed duplicate checks before posting, preserving the evidence-to-ledger boundary.
- Scanned PDF pages use bounded local canvas OCR with one reusable worker and guaranteed resource cleanup; extracted text remains untrusted review evidence.
- Native SMS delivery collection stores owner-scoped evidence in app-private storage without auth tokens; authenticated foreground reconciliation controls upload, and sign-out or revocation stops collection and clears queued evidence.
- Keep platform presentation in shared semantic CSS tokens and UI primitives; a Unicode-scoped font face assigns digits/symbols independently of letters without rewriting rendered data.
- Embed compressed font faces in shared CSS so bundled native WebViews use the same typography without depending on Lovable-only asset routes.
- Render capture totals and statement reconciliation from the same parsed preview evidence; summaries never imply verified payments or write ledger records.