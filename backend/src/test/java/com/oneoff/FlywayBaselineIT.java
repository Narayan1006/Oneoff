package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest
class FlywayBaselineIT extends AbstractIntegrationTest {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void flywayAppliesBaselineAndPartialUniqueIndex() {
        Integer vectorExtCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM pg_extension WHERE extname = 'vector'",
            Integer.class
        );
        assertThat(vectorExtCount).isEqualTo(1);

        Integer partialIdxCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM pg_indexes WHERE indexname = 'uq_claims_active_component'",
            Integer.class
        );
        assertThat(partialIdxCount).isEqualTo(1);
    }
}
