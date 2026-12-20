# Security Specification — ГеоОпора

## Data Invariants
1. A `/users/{userId}` document can only be created when `userId == request.auth.uid`, `uid == request.auth.uid`, `role == 'user'`, `status == 'active'`, `checksCount == 1`, `createdAt == request.time`, and `lastActiveAt == request.time`.
2. New user registration is blocked unless `/app_settings/access` does not exist or has `allowRegistration == true` (admin override allowed).
3. Regular users can only read and update their own `/users/{userId}` document and can never list `/users`.
4. Regular users can only increment `checksCount` by `0` or `1` and update `lastActiveAt` to `request.time`, and only while `existing().status == 'active'`.
5. `uid`, `login`, and `createdAt` are immutable after creation.
6. Only a verified owner admin (`vailplum@me.com` with `email_verified == true`) or a UID present in `/admins/{uid}` may list `/users`, toggle `status` (`active` / `blocked`), delete users, manage `/admins`, or update `/app_settings/access`.
7. No PII (real email, phone, address) is stored in `/users/{userId}`.

## Dirty Dozen Malicious Payloads (must all return PERMISSION_DENIED)
1. **Self-assigned admin role on signup**: `{ uid: ME, login: "bob", role: "admin", status: "active", checksCount: 1, createdAt: serverTs, lastActiveAt: serverTs }`
2. **Shadow ghost field on signup**: `{ ..., isVerified: true }`
3. **Spoofed UID on signup**: `doc /users/otherUid` with `uid: "otherUid"` by `ME`
4. **Backdated timestamp on signup**: `createdAt: "2020-01-01T00:00:00Z"`
5. **Unverified admin email spoof**: unverified account registering `vailplum@me.com` attempting to list `/users`
6. **Privilege escalation on update**: user updating own `role` from `"user"` to `"admin"`
7. **Self-unblock attack**: blocked user updating own `status` from `"blocked"` to `"active"`
8. **Counter inflation attack**: user updating `checksCount` from `1` to `999999`
9. **Login spoofing on update**: user changing immutable `login` field
10. **Cross-user read/list scraping**: regular user calling `getDocs(collection(db, 'users'))` or `getDoc(doc(db, 'users', 'other'))`
11. **Signup while registration closed**: new user creating `/users/{uid}` when `/app_settings/access.allowRegistration == false`
12. **Poisoned ID / oversize login**: `doc /users/` + 200-char ID or `login: "a".repeat(500)`
