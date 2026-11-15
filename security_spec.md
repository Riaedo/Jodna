# CardPulse (Jodna) Security Specification & Red Team Audit

## 1. Data Invariants
1. **User Identity Invariant**: A user document at `/users/{userId}` can only be read, created, or updated by the authenticated user whose `request.auth.uid == userId` and `isValidId(userId)`.
2. **Subcollection Relational Gate**: A credit card at `/users/{userId}/cards/{cardId}` or transaction at `/users/{userId}/transactions/{transactionId}` strictly belongs to the path owner (`request.auth.uid == userId`) and must store `userId == request.auth.uid` and `id == cardId / transactionId`.
3. **Immutability of Identity & Creation**: Existing `userId`, `id`, and `createdAt` cannot be reassigned or altered during updates (except backfilling missing/null legacy `userId`, `id`, or `createdAt` to the verified path/server timestamp).
4. **Shadow-Field Prevention**: Both `create` (`keys().hasOnly(...)`) and `update` (`affectedKeys().hasOnly(...)`) strictly restrict fields to declared schema keys (`userProfileAllowedKeys`, `creditCardAllowedKeys`, `transactionAllowedKeys`), and `bgPosition` strictly allows only `['x', 'y', 'zoom']`.
5. **Temporal Integrity**: `createdAt`, `updatedAt`, and `migratedAt` on new writes/modifications must equal `request.time`. Legacy ISO strings already stored in existing documents are tolerated only if untouched until normalized.
6. **Denial-of-Wallet, Payload Scale & Injection Guard**:
   - All document IDs (`userId`, `cardId`, `transactionId`, `cardId` reference) must match `^[a-zA-Z0-9_\-]+$` and be <= 128 chars.
   - Installment IDs and `installmentGroupId` are generated via ASCII/UUID generators (`generateSafeId` / `deriveSafeAsciiId`) — never raw Thai/Unicode strings.
   - Strings have strict volumetric bounds (`name <= 100`, `bank <= 100`, `last4 <= 10`, `title <= 200`, `note <= 500`, `brandName <= 100`, `brandTagline <= 200`, `brandLogo <= 200000`, `bgImage <= 600000`, `paidDate <= 40`).
   - Arrays (`tags`) are bounded to `.size() <= 10` with element type/size checks (`tags[0] is string && tags[0].size() <= 100`).
   - `bgOpacity` is standardized to `[0, 1]` in storage and on any new write/update (`20–90%` in UI), while legacy `> 1` values (up to `100`) are auto-healed to `0..1` without breaking unrelated merges.
   - `totalInstallments` and `currentInstallment` support `1..240` months.

## 2. The "Dirty Dozen" + Legacy & Cross-UID Payloads

1. **Payload 1: Unauthenticated Read**
   - Path: `/users/user_123/cards/card_abc`, `auth: null` -> PERMISSION_DENIED.
2. **Payload 2: Cross-Tenant Read / Write**
   - Path: `/users/victim_user/cards/card_123`, `auth: { uid: 'attacker_user' }` -> PERMISSION_DENIED.
3. **Payload 3: Identity Spoofing on Card Creation**
   - Path: `/users/attacker_user/cards/card_123`, `userId: 'victim_user'` -> PERMISSION_DENIED.
4. **Payload 4: ID Injection / Thai Unicode ID Attack**
   - Path: `/users/user_123/transactions/ค่าผ่อนมือถือ_งวด1` -> Rejected by `isValidId` regex `^[a-zA-Z0-9_\-]+$` -> PERMISSION_DENIED.
5. **Payload 5: Massive String Buffer Overflow (No Silent Truncation)**
   - `name.length > 100` or `title.length > 200` or `note.length > 500` -> Blocked client-side with `PayloadValidationError` (clear Thai message) AND rejected server-side with PERMISSION_DENIED.
6. **Payload 6: Shadow Field Injection**
   - Extra key `isAdminOverride: true` in create or update -> Rejected by `hasOnly` -> PERMISSION_DENIED.
7. **Payload 7: Unbounded Array Injection**
   - `tags` list with > 10 items or non-string first element -> Rejected -> PERMISSION_DENIED.
8. **Payload 8: Immutable Field Tampering**
   - Updating `userId`, `id`, or `createdAt` to another value on an existing doc -> Rejected -> PERMISSION_DENIED.
9. **Payload 9: Out-of-Range `bgOpacity` on New Write**
   - Creating or updating `bgOpacity: 65` directly (without `0..1` scale) -> Rejected on `create` and on `update` when `'bgOpacity' in affectedKeys()` -> PERMISSION_DENIED.
10. **Payload 10: Negative Expense Amount / Invalid Installment Terms**
    - `amount: -99999` or `totalInstallments: 241` -> Rejected -> PERMISSION_DENIED.
11. **Payload 11: Client Timestamp Forgery**
    - Setting `createdAt` or `updatedAt` to a fabricated timestamp != `request.time` -> Rejected -> PERMISSION_DENIED.
12. **Payload 12: Catch-all Document Traversal**
    - Accessing `/some_other_collection/data` -> PERMISSION_DENIED.
13. **Legacy Compatibility Vector (Allowed Safely for Authenticated Owner)**
    - Updating `brandName` on an existing `/users/{uid}` doc whose pre-existing untouched `bgOpacity` is `65`, or updating an existing `/users/{uid}/transactions/{txId}` whose pre-existing `createdAt` was an ISO string and `paidDate` was >20 chars (up to 40) -> **ALLOWED** for `isOwner(userId)` while auto-healing to `0..1` and `YYYY-MM-DD`.
