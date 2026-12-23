# ORLIVA Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Default Deny**: Every collection path not explicitly matched is denied (`match /{document=**}`).
2. **RBAC Role Isolation**: Roles (`super_admin`, `order_manager`, `inventory_manager`, `accountant`, `customer_support`) are stored strictly in `/admins/{uid}` (or bootstrapped for verified `rothykhan001@gmail.com`). Regular customers can never self-assign admin roles.
3. **PII Isolation**: `/users/{userId}`, `/customers/{customerId}`, `/orders/{orderId}`, and `/returnRequests/{requestId}` never allow blanket reads or list queries by non-staff users; customers can only read/list documents where `resource.data.userId == request.auth.uid`.
4. **Immutable Ledgers**: `/stockMovements/{movementId}` and `/auditLogs/{logId}` are append-only (`allow update, delete: if false`).
5. **Authenticity Lookup Without Scraping**: `/verificationCodes/{codeId}` permits single-document `get` by validated `codeId` for public verification on `/verify-product`, while denying public `list` queries so attackers cannot enumerate valid serials.
6. **Temporal & Structural Integrity**: All writes validate `isValidId()` on single-document operations, enforce `hasAll`/`hasOnly` keys on create, `affectedKeys().hasOnly()` on update, string `.size()` bounds, and server timestamps (`request.time`).

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Privilege Escalation**: Customer attempts `create` on `/admins/{uid}` with `{ role: "super_admin" }`.
2. **Email Spoofing**: Unverified token (`email_verified: false`) with email `rothykhan001@gmail.com` attempts to update `/products/p1`.
3. **PII Blanket Read**: Customer B attempts `get` on `/users/{customerA}` or `/customers/{customerA}`.
4. **Order Scraping (`allow list`)**: Customer attempts unbounded `list` on `/orders` without `userId == request.auth.uid`.
5. **Shadow Field Injection**: Customer creates `/reviews/r1` containing unauthorized ghost field `isAdmin: true`.
6. **Identity Spoofing on Order**: Customer A creates `/orders/o1` with `userId: "customerB_uid"`.
7. **Terminal State Mutation**: Non-admin attempts to update an order already in `status: "delivered"` or `status: "cancelled"`.
8. **Ledger Tampering**: Staff attempts to `update` or `delete` an existing `/stockMovements/sm1` or `/auditLogs/al1`.
9. **Verification Code Enumeration**: Public visitor attempts `list` on `/verificationCodes` to scrape serial numbers.
10. **ID Poisoning**: Attacker attempts `get` or `create` with a 1.5KB document ID containing illegal characters (`../../admin`).
11. **Role Boundary Violation**: `customer_support` attempts to write to `/expenses/e1` or `/admins/u2`.
12. **Timestamp Spoofing**: Client attempts to create `/orders/o2` with a backdated client timestamp instead of `serverTimestamp()` (`request.time`).
