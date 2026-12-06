# ADR-001: Modular Monolith Architecture

## Context
OneOff is built by a single developer as a portfolio project with strict transactional invariants (atomic claims, quota checks, and file delivery).

## Decision
Build the backend as a **modular monolith** in a single Spring Boot application, separated into clean internal packages (`api`, `service`, `domain`, `repository`, `ai`, `storage`, `security`).

## Alternatives
1. **Microservices** (separate Auth, Claim, AI, and Media services) — introduces distributed transactions, network latency, and complex local/CI orchestration.
2. **Serverless Functions** — poor fit for long-lived connection pools, row-level locking (`SELECT ... FOR UPDATE`), and synchronous image processing.

## Consequences
- **Positive**: Single ACID transaction across `users`, `components`, `claims`, and `deliveries`; simple Docker Compose and GitHub Actions CI.
- **Negative**: Scaling individual modules independently (e.g., image watermarking) requires extracting a worker later; single-process memory limits apply.

## Interview Defense
I chose a modular monolith because OneOff's core problem is ACID correctness across users, components, and claims, not independent team scaling. Keeping everything in one Spring Boot process lets us enforce `SELECT ... FOR UPDATE` and partial unique indexes in a single database transaction without distributed locks or eventual consistency bugs. Package boundaries keep the AI and storage modules decoupled enough to extract later if needed.
