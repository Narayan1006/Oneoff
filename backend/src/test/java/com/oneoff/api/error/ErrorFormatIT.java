package com.oneoff.api.error;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.oneoff.AbstractIntegrationTest;
import com.oneoff.api.LoadTestController;
import com.oneoff.config.LoadTestSeedConfig;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class ErrorFormatIT extends AbstractIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ApplicationContext applicationContext;

    @Test
    void healthEndpointReturns200WithRequestIdHeader() throws Exception {
        mockMvc.perform(get("/api/health"))
            .andExpect(status().isOk())
            .andExpect(header().exists(RequestIdFilter.REQUEST_ID_HEADER))
            .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    @WithMockUser
    void notFoundReturnsStructuredErrorWithoutStackTrace() throws Exception {
        mockMvc.perform(get("/api/does-not-exist"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("NOT_FOUND"))
            .andExpect(jsonPath("$.requestId").isNotEmpty())
            .andExpect(jsonPath("$.timestamp").isNotEmpty())
            .andExpect(jsonPath("$.message").value(not(containsString("Exception"))));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void loadtestBeansAndEndpointsDoNotExistInDefaultProfile() throws Exception {
        assertThat(applicationContext.getBeansOfType(LoadTestController.class)).isEmpty();
        assertThat(applicationContext.getBeansOfType(LoadTestSeedConfig.class)).isEmpty();
        mockMvc.perform(post("/api/loadtest/reset"))
            .andExpect(status().isNotFound());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void wrongMethodReturns405WithoutInternals() throws Exception {
        mockMvc.perform(get("/api/admin/components"))
            .andExpect(status().isMethodNotAllowed())
            .andExpect(jsonPath("$.code").value("METHOD_NOT_ALLOWED"))
            .andExpect(jsonPath("$.requestId").isNotEmpty())
            .andExpect(jsonPath("$.timestamp").isNotEmpty())
            .andExpect(jsonPath("$.message").value(not(containsString("Exception"))));
    }

    @Test
    @WithMockUser
    void invalidUuidPathVariableReturns400WithoutInternals() throws Exception {
        mockMvc.perform(post("/api/claims/undefined/confirm"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("BAD_REQUEST"))
            .andExpect(jsonPath("$.requestId").isNotEmpty())
            .andExpect(jsonPath("$.timestamp").isNotEmpty())
            .andExpect(jsonPath("$.message").value(not(containsString("UUID"))))
            .andExpect(jsonPath("$.message").value(not(containsString("Exception"))));
    }

    @Test
    void rejectedCorsOriginReturns403InStandardFormat() throws Exception {
        mockMvc.perform(get("/api/components").header("Origin", "https://evil.example.com"))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("CORS_FORBIDDEN"))
            .andExpect(jsonPath("$.message").value("Origin is not allowed by CORS policy."))
            .andExpect(jsonPath("$.timestamp").isNotEmpty());
    }
}
