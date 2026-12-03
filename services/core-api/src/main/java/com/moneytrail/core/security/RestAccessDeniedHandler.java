package com.moneytrail.core.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.stereotype.Component;

@Component
public class RestAccessDeniedHandler implements AccessDeniedHandler {

    private final ProblemDetailsFactory problemDetailsFactory;
    private final ObjectMapper objectMapper;
    private final AuditLogService auditLogService;

    public RestAccessDeniedHandler(
        ProblemDetailsFactory problemDetailsFactory,
        ObjectMapper objectMapper,
        AuditLogService auditLogService
    ) {
        this.problemDetailsFactory = problemDetailsFactory;
        this.objectMapper = objectMapper;
        this.auditLogService = auditLogService;
    }

    @Override
    public void handle(
        HttpServletRequest request,
        HttpServletResponse response,
        AccessDeniedException accessDeniedException
    ) throws IOException {
        recordAccessDenied(request);
        if (response.isCommitted()) {
            return;
        }
        ProblemDetail problem = problemDetailsFactory.create(
            HttpStatus.FORBIDDEN,
            "access-denied",
            "Forbidden",
            "Insufficient permissions to access this resource.",
            request.getRequestURI()
        );
        response.setStatus(HttpStatus.FORBIDDEN.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        objectMapper.writeValue(response.getOutputStream(), problem);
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
