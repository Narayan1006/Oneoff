# ADR-006: AI Through the Service Layer Only

## Context
OneOff uses Spring AI for semantic search, owner-scoped component tweaking, and admin metadata suggestions. AI outputs and user prompts are untrusted inputs.

## Decision
All AI features (`com.oneoff.ai`) **must call the existing service layer** (`ComponentService`, `DeliveryService`, `StorageService`) as the authenticated user—never directly calling repositories, bypassing ownership checks, or executing generated code.

## Alternatives
1. **Direct Repository / Raw SQL Access from AI Tools** — risks bypassing ownership checks, quota rules, and zip validation (IDOR or data leakage).
2. **Autonomous Agent with Arbitrary File/Shell Tools** — severe prompt-injection and remote code execution risk.

## Consequences
- **Positive**: Ownership checks (403 for non-owners), zip/extension validation, size caps, and audit logging apply identically to AI and normal HTTP requests.
- **Negative**: AI features are bounded to explicit, typed service methods rather than open-ended queries.

## Interview Defense
We route every AI feature through the same Spring `@Service` layer that handles normal HTTP requests, running under the authenticated user's security context. That means an AI tweak request cannot bypass ownership checks, and AI-generated files go through the exact same extension and size validation as manual uploads. Combined with treating retrieved text strictly as data and capping tool calls per request, this prevents prompt injection from escalating privileges.
