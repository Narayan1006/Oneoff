# Engineering Notes

## Spring Boot 4 / Testcontainers 2 Migration Gotchas

1. **WebMVC Starter Renamed**: `spring-boot-starter-web` is deprecated in Spring Boot 4.x in favor of `spring-boot-starter-webmvc`.
2. **Modular Test Starters**: `@AutoConfigureMockMvc` moved from `org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc` to `org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc`, and requires `spring-boot-starter-webmvc-test`. Similarly, Spring Security test auto-configuration for `MockMvc` requires `spring-boot-starter-security-test`.
3. **Flyway Starter**: Flyway auto-configuration moved into its own starter `org.springframework.boot:spring-boot-starter-flyway` (paired with `org.flywaydb:flyway-database-postgresql`).
4. **Testcontainers 2.0 Coordinates & Package**: Spring Boot 4.1 manages Testcontainers 2.x, where `org.testcontainers:postgresql` and `org.testcontainers:junit-jupiter` were renamed to `org.testcontainers:testcontainers-postgresql` and `org.testcontainers:testcontainers-junit-jupiter`. `PostgreSQLContainer` moved from `org.testcontainers.containers.PostgreSQLContainer` to `org.testcontainers.postgresql.PostgreSQLContainer` (non-generic).
5. **Singleton Container for TestContext Caching**: Multiple `@SpringBootTest` classes with separate `@Container` fields can share a cached `ApplicationContext` while stopping the first container; using a shared `AbstractIntegrationTest` with a `static` started `@ServiceConnection` container keeps the JDBC pool valid across all `*IT` classes.
6. **Jackson 3 Package**: Spring Boot 4.x uses Jackson 3 (`tools.jackson.databind.ObjectMapper` / `JsonNode`) instead of `com.fasterxml.jackson.databind.*`.
7. **Java2D Fonts in Slim JRE Containers**: `eclipse-temurin:21-jre` omits `fontconfig` and system fonts; Java2D `Graphics2D.drawString(...)` requires installing `fontconfig` and `fonts-dejavu-core` in `backend/Dockerfile`.
8. **HTTP 422 in Spring Boot 4.1**: `HttpStatus.UNPROCESSABLE_ENTITY` is deprecated in Spring Framework 7 / Boot 4.1 in favor of `HttpStatus.UNPROCESSABLE_CONTENT` (still status `422`).
9. **YAML Sexagesimal Parsing**: Unquoted `20:00` in `application.yml` is parsed by SnakeYAML as base-60 integer `1200`; always quote time strings like `"20:00"` (and quote the entire `${DROPS_TIME_LOCAL:20:00}` expression as `"${DROPS_TIME_LOCAL:20:00}"` so Spring does not include literal quotes in the default).
10. **Test-Only `loadtest` Profile**: `LoadTestSeedConfig` (`@Profile("loadtest")`) raises rate limits and seeds synthetic users/components for k6; it refuses to start unless `LOADTEST_ENABLED=true`.
