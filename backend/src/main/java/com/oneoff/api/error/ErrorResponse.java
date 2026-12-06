package com.oneoff.api.error;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.Map;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record ErrorResponse(
    String code,
    String message,
    String requestId,
    Instant timestamp,
    Map<String, Object> details
) {
    public ErrorResponse(String code, String message, String requestId, Instant timestamp) {
        this(code, message, requestId, timestamp, null);
    }
}
