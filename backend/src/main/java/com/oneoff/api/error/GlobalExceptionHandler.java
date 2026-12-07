package com.oneoff.api.error;

import com.oneoff.api.AuthController.CsrfForbiddenException;
import com.oneoff.api.AuthController.RateLimitExceededException;
import com.oneoff.service.AuthService.DuplicateResourceException;
import com.oneoff.service.AuthService.UnauthorizedException;
import com.oneoff.service.ClaimService.ClaimConflictException;
import com.oneoff.service.ClaimService.IdempotencyReuseException;
import com.oneoff.service.ClaimService.QuotaExceededException;
import com.oneoff.service.ComponentService.InvalidScheduleException;
import com.oneoff.service.ComponentService.ResourceNotFoundException;
import com.oneoff.service.ComponentService.StateConflictException;
import com.oneoff.storage.ZipValidator.InvalidUploadException;
import jakarta.persistence.LockTimeoutException;
import jakarta.persistence.PessimisticLockException;
import jakarta.validation.ConstraintViolationException;
import java.time.Instant;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(CsrfForbiddenException.class)
    public ResponseEntity<ErrorResponse> handleCsrfForbidden(CsrfForbiddenException ex) {
        return build(HttpStatus.FORBIDDEN, "CSRF_FORBIDDEN", ex.getMessage());
    }

    @ExceptionHandler({NoResourceFoundException.class, ResourceNotFoundException.class})
    public ResponseEntity<ErrorResponse> handleNotFound(Exception ex) {
        return build(HttpStatus.NOT_FOUND, "NOT_FOUND", "Resource not found.");
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleMethodNotAllowed(HttpRequestMethodNotSupportedException ex) {
        return build(HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "HTTP method not allowed for this endpoint.");
    }

    @ExceptionHandler({
        MethodArgumentNotValidException.class,
        MethodArgumentTypeMismatchException.class,
        ConstraintViolationException.class,
        IllegalArgumentException.class,
        MissingServletRequestPartException.class,
        MissingRequestHeaderException.class,
        HttpMessageNotReadableException.class
    })
    public ResponseEntity<ErrorResponse> handleBadRequest(Exception ex) {
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Invalid request parameters.");
    }

    @ExceptionHandler(InvalidUploadException.class)
    public ResponseEntity<ErrorResponse> handleInvalidUpload(InvalidUploadException ex) {
        return build(HttpStatus.BAD_REQUEST, "INVALID_UPLOAD", ex.getMessage());
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ErrorResponse> handleMaxUploadSize(MaxUploadSizeExceededException ex) {
        return build(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE", "Uploaded payload exceeds size limit.");
    }

    @ExceptionHandler(UnauthorizedException.class)
    public ResponseEntity<ErrorResponse> handleUnauthorized(UnauthorizedException ex) {
        return build(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", ex.getMessage());
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ErrorResponse> handleForbidden(AccessDeniedException ex) {
        return build(HttpStatus.FORBIDDEN, "FORBIDDEN", "Access denied.");
    }

    @ExceptionHandler({DuplicateResourceException.class, StateConflictException.class})
    public ResponseEntity<ErrorResponse> handleConflict(RuntimeException ex) {
        return build(HttpStatus.CONFLICT, "CONFLICT", ex.getMessage());
    }

    @ExceptionHandler(QuotaExceededException.class)
    public ResponseEntity<ErrorResponse> handleQuotaExceeded(QuotaExceededException ex) {
        String requestId = MDC.get(RequestIdFilter.MDC_KEY);
        ErrorResponse body = new ErrorResponse(
            ex.getCode(),
            ex.getMessage(),
            requestId,
            Instant.now(),
            Map.of("nextSlotOpensAt", ex.getNextSlotOpensAt().toString())
        );
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(ClaimConflictException.class)
    public ResponseEntity<ErrorResponse> handleClaimConflict(ClaimConflictException ex) {
        return build(HttpStatus.CONFLICT, ex.getCode(), ex.getMessage());
    }

    @ExceptionHandler({InvalidScheduleException.class, IdempotencyReuseException.class})
    public ResponseEntity<ErrorResponse> handleUnprocessable(RuntimeException ex) {
        String code = ex instanceof IdempotencyReuseException ? "IDEMPOTENCY_KEY_REUSE" : "UNPROCESSABLE_ENTITY";
        return build(HttpStatus.UNPROCESSABLE_CONTENT, code, ex.getMessage());
    }

    @ExceptionHandler({
        PessimisticLockingFailureException.class,
        CannotAcquireLockException.class,
        LockTimeoutException.class,
        PessimisticLockException.class
    })
    public ResponseEntity<ErrorResponse> handleLockContention(Exception ex) {
        String requestId = MDC.get(RequestIdFilter.MDC_KEY);
        ErrorResponse body = new ErrorResponse("LOCK_CONTENTION", "Resource is busy, please retry.", requestId, Instant.now());
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
            .header(HttpHeaders.RETRY_AFTER, "1")
            .body(body);
    }

    @ExceptionHandler(RateLimitExceededException.class)
    public ResponseEntity<ErrorResponse> handleRateLimit(RateLimitExceededException ex) {
        String requestId = MDC.get(RequestIdFilter.MDC_KEY);
        ErrorResponse body = new ErrorResponse("RATE_LIMITED", ex.getMessage(), requestId, Instant.now());
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
            .header(HttpHeaders.RETRY_AFTER, String.valueOf(ex.getRetryAfterSeconds()))
            .body(body);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnexpected(Exception ex) {
        log.error("Unhandled exception for requestId={}", MDC.get(RequestIdFilter.MDC_KEY), ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "An unexpected error occurred.");
    }

    private ResponseEntity<ErrorResponse> build(HttpStatus status, String code, String message) {
        String requestId = MDC.get(RequestIdFilter.MDC_KEY);
        ErrorResponse body = new ErrorResponse(code, message, requestId, Instant.now());
        return ResponseEntity.status(status).body(body);
    }
}
