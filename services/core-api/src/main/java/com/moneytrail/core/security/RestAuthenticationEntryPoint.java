package com.moneytrail.core.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.stereotype.Component;

@Component
public class RestAuthenticationEntryPoint implements AuthenticationEntryPoint {

    private final ProblemDetailsFactory problemDetailsFactory;
    private final ObjectMapper objectMapper;

    public RestAuthenticationEntryPoint(
        ProblemDetailsFactory problemDetailsFactory,
        ObjectMapper objectMapper
    ) {
        this.problemDetailsFactory = problemDetailsFactory;
        this.objectMapper = objectMapper;
    }

    @Override
    public void commence(
        HttpServletRequest request,
        HttpServletResponse response,
        AuthenticationException authException
    ) throws IOException {
        if (response.isCommitted()) {
            return;
        }
        ProblemDetail problem = problemDetailsFactory.create(
            HttpStatus.UNAUTHORIZED,
            "authentication-required",
            "Unauthorized",
            "Authentication is required or the provided token is invalid.",
            request.getRequestURI()
        );
        response.setStatus(HttpStatus.UNAUTHORIZED.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        objectMapper.writeValue(response.getOutputStream(), problem);
    }
}
