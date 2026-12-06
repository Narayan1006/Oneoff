package com.oneoff;

import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@TestPropertySource(properties = {
    "oneoff.security.jwt-secret=test-jwt-secret-key-with-at-least-32-characters"
})
public abstract class AbstractIntegrationTest {

    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer(
        DockerImageName.parse("pgvector/pgvector:pg16").asCompatibleSubstituteFor("postgres")
    ).withCommand("postgres", "-c", "max_connections=300");

    static {
        postgres.start();
    }
}
