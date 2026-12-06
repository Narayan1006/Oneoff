# ADR-002: PostgreSQL with pgvector

## Context
OneOff needs ACID transactions for claims/quotas, relational integrity for ownership/audit, and vector similarity search for AI component discovery.

## Decision
Use **PostgreSQL** with the **`pgvector`** extension as the single data store for relational data, idempotency keys, and component metadata embeddings.

## Alternatives
1. **PostgreSQL + Dedicated Vector DB (Pinecone/Qdrant/Milvus)** — requires dual writes, eventual consistency sync, and extra infrastructure in Docker/CI.
2. **MySQL + In-Memory/Lucene Vector Search** — lacks native transactional vector storage and partial unique indexes (`WHERE state IN (...)`).

## Consequences
- **Positive**: Partial unique indexes (`claims(component_id) WHERE state IN ('HELD', 'CONFIRMED')`) and `pgvector` live in one ACID database; Testcontainers runs one `pgvector/pgvector` container in CI.
- **Negative**: At millions of vectors, a dedicated vector engine scales better; for OneOff's catalog size (tens to thousands of components), `pgvector` is fast and exact.

## Interview Defense
Using PostgreSQL with `pgvector` eliminates the dual-write sync problem between a relational database and a separate vector store. It also gives us PostgreSQL's partial unique indexes, which act as our database-level safety net against double claims. In CI, we only need a single `pgvector` Testcontainer to test both concurrency and semantic search end-to-end.
