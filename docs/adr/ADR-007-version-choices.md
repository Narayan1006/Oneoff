# ADR-007: Java, Spring Boot, and Spring AI Version Choices

## Context
The stack requires Java, Spring Boot, and Spring AI. Spring AI compatibility tightly tracks Spring Boot minor lines, and we prioritize stability, maintained patch releases, and CI reliability over bleeding-edge releases. Milestone and RC versions are excluded.

## Compatibility Research (Verified December 6, 2026)
- **Option A — Spring Boot 4.2.0 + Spring AI 2.1.0**: Spring Boot 4.2.0 (GA Nov 19, 2026) + Spring AI 2.1.0 (GA Nov 20, 2026). Newest line, ~2 weeks old; Spring AI 2.1 deprecates `ChatMemory` in favor of session memory.
- **Option B — Spring Boot 4.1.3 + Spring AI 2.0.3**: Spring Boot 4.1.3 (GA Nov 20, 2026) + Spring AI 2.0.3 (GA late Nov 2026, includes CVE fixes). Both lines are actively maintained and battle-tested on the Spring Boot 4.x baseline.
- **Option C — Spring Boot 3.5.x + Spring AI 1.x**: Older LTS-era Boot 3.x baseline.

## Decision
Adopt **Java 21 LTS**, **Spring Boot 4.1.3** (latest 4.1.x patch >= 4.1.3), and **Spring AI 2.0.3** (latest 2.0.x patch >= 2.0.3). Upgrading to **Spring Boot 4.2 + Spring AI 2.1** is a planned later step once the 2.1 line matures.

## Alternatives
1. **Spring Boot 4.2.0 + Spring AI 2.1.0** — only ~2 weeks old at project start and deprecates `ChatMemory` in favor of session memory, adding churn for a fresher portfolio build.
2. **Spring Boot 3.5.x + Spring AI 1.x** — skips the Spring Boot 4 / Spring AI 2 generation unnecessarily.

## Consequences
- **Positive**: Stable, maintained GA patch releases (`4.1.3` + `2.0.3`) with recent CVE fixes, Java 21 LTS compatibility, and zero milestone/RC dependencies.
- **Negative**: A future upgrade to Boot 4.2 + Spring AI 2.1 will be needed to adopt session memory.

## Interview Defense
Before choosing versions, I compared the three supported Spring Boot and Spring AI lines: `3.5 + 1.x`, `4.1 + 2.0`, and `4.2 + 2.1`. Although `4.2.0` and `2.1.0` are the newest GA releases, `2.1.0` is only two weeks old and deprecates `ChatMemory` in favor of session memory. I chose `Spring Boot 4.1.3` with `Spring AI 2.0.3` on `Java 21 LTS` because both lines are actively maintained with recent security patches, and we can plan a clean upgrade to `4.2 + 2.1` later.
