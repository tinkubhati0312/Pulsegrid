# Liquidity Observer Firestore Security Specification

## 1. Data Invariants
1. Every document lives under `/users/{userId}` where `userId == request.auth.uid` and the user has a verified email (`request.auth.token.email_verified == true`).
2. User PII (`email`) is stored strictly inside `/users/{userId}`, readable and writable **only** by the owning user. There is no `allow list` on `/users`.
3. Every subcollection document (`alerts`, `alertHistory`, `positions`, `trades`) carries an immutable `ownerId` equal to both `request.auth.uid` and the parent `{userId}` path segment, and `id` matching the document ID.
4. All document IDs (`userId`, `alertId`, `eventId`, `positionId`, `tradeId`) match `^[a-zA-Z0-9_-]+$` and have length `<= 128`.
5. Server timestamps (`createdAt`, `updatedAt`) are strictly pinned to `request.time`. Client-forged timestamps are rejected.
6. Immutable fields (`uid`, `ownerId`, `id`, `createdAt`, `createdAtMs`, `openedAtMs`, `symbol`, `market`, `side`, `initialQuantity`, `entryPrice`) cannot be modified on update.
7. Closed trades (`trades`) and alert history events (`alertHistory`) are append-only/deletable (no `update` allowed).
8. `watchlist` array is strictly bounded to `<= 100` string symbols.
9. Default deny catch-all blocks every unlisted path (including `/test/connection`).

## 2. "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read of `/users/u1`** — `auth: null` -> DENIED.
2. **Cross-user read of `/users/u2` (PII leak)** — `auth.uid: 'u1'` reading `/users/u2` -> DENIED.
3. **Collection list scrape of `/users`** — `auth.uid: 'u1'` listing `/users` -> DENIED.
4. **Unverified email write** — `auth.token.email_verified: false` creating `/users/u1` -> DENIED.
5. **Identity spoofing** — `auth.uid: 'u1'` creating `/users/u1/alerts/a1` with `ownerId: 'u2'` -> DENIED.
6. **Shadow/ghost field injection** — creating `/users/u1` with extra key `isAdmin: true` -> DENIED (`hasOnly`).
7. **ID poisoning** — creating `/users/u1/positions/<1500-char-junk>` -> DENIED (`isValidId`).
8. **Type/value poisoning on update** — updating `/users/u1` setting `theme: 'neon'` or `watchlist` of 150 items -> DENIED (`isValidUserProfile`).
9. **Client-forged timestamp** — creating `/users/u1/trades/t1` with `createdAt: new Date(0)` instead of `serverTimestamp()` -> DENIED (`createdAt == request.time`).
10. **Closed trade tampering** — updating `/users/u1/trades/t1` to inflate `pnl` -> DENIED (`allow update: if false`).
11. **Terminal state bypass / immutable field edit** — updating `/users/u1/positions/p1` to change `entryPrice` or `side` -> DENIED (`affectedKeys().hasOnly(...)`).
12. **Cross-user query scrape** — `auth.uid: 'u1'` listing `/users/u2/trades` -> DENIED (`resource.data.ownerId == request.auth.uid`).
