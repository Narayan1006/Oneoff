package com.oneoff;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.yaml.snakeyaml.Yaml;

@SpringBootTest
class OpenApiContractIT extends AbstractIntegrationTest {

    private static final Set<String> ALLOWLISTED_PREFIXES = Set.of(
        "/error",
        "/actuator",
        "/api/loadtest"
    );

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    private RequestMappingHandlerMapping handlerMapping;

    @Test
    @SuppressWarnings("unchecked")
    void openApiSpecAndRunningAppEndpointsMatchExactly() throws Exception {
        Path specPath = Files.exists(Path.of("docs/openapi.yaml"))
            ? Path.of("docs/openapi.yaml")
            : Path.of("../docs/openapi.yaml");
        assertThat(Files.exists(specPath)).as("docs/openapi.yaml must exist").isTrue();

        Set<String> specEndpoints = new HashSet<>();
        try (InputStream in = Files.newInputStream(specPath)) {
            Map<String, Object> root = new Yaml().load(in);
            Map<String, Map<String, Object>> paths = (Map<String, Map<String, Object>>) root.get("paths");
            assertThat(paths).isNotEmpty();
            for (var pathEntry : paths.entrySet()) {
                String path = normalizePath(pathEntry.getKey());
                for (String method : pathEntry.getValue().keySet()) {
                    specEndpoints.add(method.toUpperCase(Locale.ROOT) + " " + path);
                }
            }
        }

        Set<String> appEndpoints = new HashSet<>();
        for (RequestMappingInfo info : handlerMapping.getHandlerMethods().keySet()) {
            Set<String> patterns = info.getPatternValues();
            Set<RequestMethod> methods = info.getMethodsCondition().getMethods();
            for (String pattern : patterns) {
                if (isAllowlisted(pattern)) {
                    continue;
                }
                String normalized = normalizePath(pattern);
                if (methods.isEmpty()) {
                    continue;
                }
                for (RequestMethod m : methods) {
                    appEndpoints.add(m.name() + " " + normalized);
                }
            }
        }

        assertThat(specEndpoints)
            .as("Every endpoint in docs/openapi.yaml must exist in the running Spring Boot app")
            .isSubsetOf(appEndpoints);
        assertThat(appEndpoints)
            .as("Every mapped application endpoint (outside allowlist) must be documented in docs/openapi.yaml")
            .isSubsetOf(specEndpoints);
    }

    private boolean isAllowlisted(String path) {
        return ALLOWLISTED_PREFIXES.stream().anyMatch(prefix -> path.equals(prefix) || path.startsWith(prefix + "/"));
    }

    private String normalizePath(String path) {
        return path.replaceAll("\\{[^}]+\\}", "{id}");
    }
}
