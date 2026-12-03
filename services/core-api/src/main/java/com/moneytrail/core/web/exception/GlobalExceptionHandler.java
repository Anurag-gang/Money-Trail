package com.moneytrail.core.web.exception;

import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.stream.StreamCapacityExceededException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpMediaTypeNotAcceptableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    private final ProblemDetailsFactory problemDetailsFactory;
    private final AuditLogService auditLogService;

    public GlobalExceptionHandler(
        ProblemDetailsFactory problemDetailsFactory,
        AuditLogService auditLogService
    ) {
        this.problemDetailsFactory = problemDetailsFactory;
        this.auditLogService = auditLogService;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ProblemDetail> handleValidation(
        MethodArgumentNotValidException ex,
        HttpServletRequest request
    ) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        for (FieldError fieldError : ex.getBindingResult().getFieldErrors()) {
            fieldErrors.putIfAbsent(fieldError.getField(), fieldError.getDefaultMessage());
        }
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.BAD_REQUEST,
            "validation-error",
            "Validation Failed",
            "Request validation failed.",
            request.getRequestURI(),
            fieldErrors
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ProblemDetail> handleConstraintViolation(
        ConstraintViolationException ex,
        HttpServletRequest request
    ) {
        Map<String, String> errors = new LinkedHashMap<>();
        ex.getConstraintViolations().forEach(v -> errors.put(v.getPropertyPath().toString(), v.getMessage()));
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.BAD_REQUEST,
            "constraint-violation",
            "Validation Failed",
            "Request parameter validation failed.",
            request.getRequestURI(),
            errors
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ProblemDetail> handleUnreadableBody(
        HttpMessageNotReadableException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.BAD_REQUEST,
            "malformed-json",
            "Malformed Request Body",
            "Request body could not be parsed.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<ProblemDetail> handleAuthentication(
        AuthenticationException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.UNAUTHORIZED,
            "authentication-failed",
            "Unauthorized",
            "Invalid credentials or authentication token.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<ProblemDetail> handleAccessDenied(
        AccessDeniedException ex,
        HttpServletRequest request
    ) {
        recordAccessDenied(request);
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.FORBIDDEN,
            "access-denied",
            "Forbidden",
            "Insufficient permissions to access this resource.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ProblemDetail> handleMethodNotAllowed(
        HttpRequestMethodNotSupportedException ex,
        HttpServletRequest request
    ) {
        Set<HttpMethod> supported = ex.getSupportedHttpMethods();
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.METHOD_NOT_ALLOWED,
            "method-not-allowed",
            "Method Not Allowed",
            "HTTP method " + ex.getMethod() + " is not supported for this endpoint.",
            request.getRequestURI()
        );
        ResponseEntity.BodyBuilder builder = ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON);
        if (supported != null && !supported.isEmpty()) {
            builder.allow(supported.toArray(new HttpMethod[0]));
        }
        return builder.body(body);
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ProblemDetail> handleUnsupportedMediaType(
        HttpMediaTypeNotSupportedException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.UNSUPPORTED_MEDIA_TYPE,
            "unsupported-media-type",
            "Unsupported Media Type",
            "Content-Type " + ex.getContentType() + " is not supported.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(HttpMediaTypeNotAcceptableException.class)
    public ResponseEntity<ProblemDetail> handleNotAcceptable(
        HttpMediaTypeNotAcceptableException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.NOT_ACCEPTABLE,
            "not-acceptable",
            "Not Acceptable",
            "No acceptable representation for the requested media type.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.NOT_ACCEPTABLE)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ProblemDetail> handleNotFound(
        NoResourceFoundException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.NOT_FOUND,
            "not-found",
            "Not Found",
            "Requested resource was not found.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(ApiNotFoundException.class)
    public ResponseEntity<ProblemDetail> handleApiNotFound(
        ApiNotFoundException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.NOT_FOUND,
            "not-found",
            "Not Found",
            ex.getMessage(),
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(ApiBadRequestException.class)
    public ResponseEntity<ProblemDetail> handleApiBadRequest(
        ApiBadRequestException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.BAD_REQUEST,
            "bad-request",
            "Bad Request",
            ex.getMessage(),
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler({ApiConflictException.class, DataIntegrityViolationException.class})
    public ResponseEntity<ProblemDetail> handleConflict(
        Exception ex,
        HttpServletRequest request
    ) {
        String detail = ex instanceof ApiConflictException
            ? ex.getMessage()
            : "The request conflicts with an existing resource.";
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.CONFLICT,
            "resource-conflict",
            "Conflict",
            detail,
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.CONFLICT)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(StreamCapacityExceededException.class)
    public ResponseEntity<ProblemDetail> handleStreamCapacity(
        StreamCapacityExceededException ex,
        HttpServletRequest request
    ) {
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.SERVICE_UNAVAILABLE,
            "stream-capacity-exceeded",
            "Stream Unavailable",
            ex.getMessage(),
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ProblemDetail> handleUnexpected(
        Exception ex,
        HttpServletRequest request
    ) {
        log.error("Unhandled exception on {} {}", request.getMethod(), request.getRequestURI(), ex);
        ProblemDetail body = problemDetailsFactory.create(
            HttpStatus.INTERNAL_SERVER_ERROR,
            "internal-error",
            "Internal Server Error",
            "An unexpected internal error occurred.",
            request.getRequestURI()
        );
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
            .contentType(MediaType.APPLICATION_PROBLEM_JSON)
            .body(body);
    }

    private void recordAccessDenied(HttpServletRequest request) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        UUID userId = null;
        String username = null;
        String role = null;
        if (auth != null && auth.getPrincipal() instanceof UserPrincipal principal) {
            userId = principal.getId();
            username = principal.getUsername();
            role = principal.getRole().name();
        }
        auditLogService.recordIndependent(new AuditLogService.AuditCommand(
            userId,
            username,
            role,
            "ACCESS_DENIED",
            "HTTP_ENDPOINT",
            request.getRequestURI(),
            "DENIED",
            request.getRemoteAddr(),
            request.getHeader("User-Agent"),
            Map.of("method", request.getMethod(), "path", request.getRequestURI())
        ));
    }
}
