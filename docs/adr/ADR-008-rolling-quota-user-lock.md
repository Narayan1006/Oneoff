# ADR-008: Rolling 7-Day Quota and User-Level Locking

## Context
To keep drops fair for college friends, each Member may hold or own at most 3 components in 7 days, and hold at most 1 at a time.

## Decision
Use a **rolling 168-hour window (`created_at >= now - 7 days`)** counting non-expired `HELD` (`expires_at > now`) and `CONFIRMED` claims (ignoring `EXPIRED` and `CANCELLED`), plus **at most 1 active non-expired `HELD` claim at a time**, enforced atomically by locking the user's row (`SELECT ... FROM users WHERE id = :userId FOR UPDATE`) before counting.

*(Clarification: Because a user can hold at most 1 component at a time, 5 parallel `hold` requests from one user on 5 different components yield **exactly 1** success; the 3-per-7-day quota is reached across sequential hold+confirm cycles.)*

## Alternatives
1. **Calendar Week (e.g., Monday 00:00 UTC or IST)** — creates timezone confusion ("why did my friend's quota reset before mine?") and midnight traffic spikes.
2. **Application-Level Check Without `users` Row Lock** — two parallel claim requests from the same user on *different* components would both read `count = 2` and both insert, reaching 4 claims.

## Consequences
- **Positive**: Zero timezone edge cases; `next_slot_opens_at` is simply `oldest_counted_claim.created_at + 7 days`; parallel requests by the same user serialize cleanly on their `users` row.
- **Negative**: A user's own concurrent requests serialize, which is desirable for quota enforcement and has zero impact on other users.

## Interview Defense
I chose a rolling 7-day window over a calendar week to avoid timezone ambiguity and Monday-midnight thundering herds, and because computing "next slot opens on" is just adding 7 days to the oldest active claim. More importantly, locking only the component row isn't enough when one user fires parallel requests at five different components. By locking the `users` row first with `SELECT ... FOR UPDATE`, we serialize that user's quota check without blocking any other user.
