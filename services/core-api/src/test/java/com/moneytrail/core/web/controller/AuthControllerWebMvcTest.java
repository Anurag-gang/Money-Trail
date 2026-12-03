package com.moneytrail.core.web.controller;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.moneytrail.core.config.CorsConfig;
import com.moneytrail.core.config.CorsProperties;
import com.moneytrail.core.config.SecurityConfig;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.security.CustomUserDetailsService;
import com.moneytrail.core.security.JwtAuthenticationFilter;
import com.moneytrail.core.security.JwtService;
import com.moneytrail.core.security.RestAccessDeniedHandler;
import com.moneytrail.core.security.RestAuthenticationEntryPoint;
import com.moneytrail.core.security.TokenBlacklistService;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AuditLogService;
import com.moneytrail.core.service.AuthService;
import com.moneytrail.core.web.dto.AuthResponse;
import com.moneytrail.core.web.dto.UserProfileResponse;
import com.moneytrail.core.web.exception.GlobalExceptionHandler;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@WebMvcTest(controllers = {AuthController.class, AuthControllerWebMvcTest.RbacTestController.class})
@Import({
    SecurityConfig.class,
    CorsConfig.class,
    GlobalExceptionHandler.class,
    ProblemDetailsFactory.class,
    RestAuthenticationEntryPoint.class,
    RestAccessDeniedHandler.class,
    JwtAuthenticationFilter.class,
    AuthControllerWebMvcTest.RbacTestController.class
})
class AuthControllerWebMvcTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private AuthService authService;

    @MockitoBean
    private JwtService jwtService;

    @MockitoBean
    private TokenBlacklistService tokenBlacklistService;

    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    @MockitoBean
    private AuditLogService auditLogService;

    @TestConfiguration
    @EnableConfigurationProperties(CorsProperties.class)
    static class TestPropsConfig {
        @org.springframework.context.annotation.Bean
        CorsProperties corsProperties() {
            return new CorsProperties(List.of("http://localhost:3001"));
        }
    }

    @RestController
    @RequestMapping("/api/v1/test")
    static class RbacTestController {

        @GetMapping("/admin-only")
        @PreAuthorize("hasRole('ADMIN')")
        public String adminOnly() {
            return "ok";
        }

        @GetMapping("/boom")
        public String boom() {
            throw new IllegalStateException("Sensitive internal database detail should never leak");
        }
    }

    @Test
    void registerValidationErrorReturnsRfc7807ProblemDetailWithFieldErrors() throws Exception {
        mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"x\",\"email\":\"not-an-email\",\"password\":\"123\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(400))
            .andExpect(jsonPath("$.title").value("Validation Failed"))
            .andExpect(jsonPath("$.errors.username").exists())
            .andExpect(jsonPath("$.errors.email").exists())
            .andExpect(jsonPath("$.errors.password").exists());
    }

    @Test
    void registerIgnoresClientRoleAndReturns201() throws Exception {
        UUID id = UUID.randomUUID();
        UserProfileResponse profile = new UserProfileResponse(
            id, "newanalyst", "new@example.com", "New Analyst", "ANALYST", true, null, Instant.now()
        );
        when(authService.register(any(), any(), any()))
            .thenReturn(new AuthResponse("jwt-token", "Bearer", 3600, profile));

        mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "username": "newanalyst",
                      "email": "new@example.com",
                      "password": "StrongPassword!1",
                      "fullName": "New Analyst",
                      "role": "ADMIN"
                    }
                    """))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.user.role").value("ANALYST"));
    }

    @Test
    void unauthenticatedProtectedEndpointsReturn401ProblemDetail() throws Exception {
        mockMvc.perform(get("/api/v1/auth/me"))
            .andExpect(status().isUnauthorized())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(401));

        mockMvc.perform(post("/api/v1/auth/logout"))
            .andExpect(status().isUnauthorized())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(401));
    }

    @Test
    void analystCannotAccessAdminPreAuthorizeEndpointAndTriggersAccessDeniedAudit() throws Exception {
        UserPrincipal analyst = new UserPrincipal(
            UUID.randomUUID(), "analyst1", "a@example.com", "hash", RoleName.ANALYST, true
        );
        var auth = new UsernamePasswordAuthenticationToken(analyst, null, analyst.getAuthorities());

        mockMvc.perform(get("/api/v1/test/admin-only")
                .with(SecurityMockMvcRequestPostProcessors.authentication(auth)))
            .andExpect(status().isForbidden())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(403));

        verify(auditLogService).recordIndependent(argThat(cmd ->
            "ACCESS_DENIED".equals(cmd.action()) && "DENIED".equals(cmd.outcome())
        ));
    }

    @Test
    void adminCanAccessAdminPreAuthorizeEndpoint() throws Exception {
        UserPrincipal admin = new UserPrincipal(
            UUID.randomUUID(), "admin1", "admin@example.com", "hash", RoleName.ADMIN, true
        );
        var auth = new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities());

        mockMvc.perform(get("/api/v1/test/admin-only")
                .with(SecurityMockMvcRequestPostProcessors.authentication(auth)))
            .andExpect(status().isOk())
            .andExpect(content().string("ok"));
    }

    @Test
    void corsPreflightAllowsConfiguredOrigin() throws Exception {
        mockMvc.perform(options("/api/v1/auth/login")
                .header("Origin", "http://localhost:3001")
                .header("Access-Control-Request-Method", "POST")
                .header("Access-Control-Request-Headers", "Content-Type,Authorization"))
            .andExpect(status().isOk())
            .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3001"));
    }

    @Test
    void unsupportedMethodReturns405ProblemDetailWithAllowHeader() throws Exception {
        UserPrincipal admin = new UserPrincipal(
            UUID.randomUUID(), "admin1", "admin@example.com", "hash", RoleName.ADMIN, true
        );
        var auth = new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities());

        mockMvc.perform(post("/api/v1/test/admin-only")
                .with(SecurityMockMvcRequestPostProcessors.authentication(auth)))
            .andExpect(status().isMethodNotAllowed())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(405))
            .andExpect(jsonPath("$.title").value("Method Not Allowed"))
            .andExpect(jsonPath("$.type").value("https://moneytrail.local/errors/method-not-allowed"))
            .andExpect(header().string("Allow", containsString("GET")));
    }

    @Test
    void unsupportedMediaTypeReturns415ProblemDetail() throws Exception {
        mockMvc.perform(post("/api/v1/auth/register")
                .contentType(MediaType.TEXT_PLAIN)
                .content("username=newanalyst"))
            .andExpect(status().isUnsupportedMediaType())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.status").value(415))
            .andExpect(jsonPath("$.title").value("Unsupported Media Type"))
            .andExpect(jsonPath("$.type").value("https://moneytrail.local/errors/unsupported-media-type"));
    }

    @Test
    void internalErrorReturnsSanitizedProblemDetailWithoutStackTrace() throws Exception {
        UserPrincipal admin = new UserPrincipal(
            UUID.randomUUID(), "admin1", "admin@example.com", "hash", RoleName.ADMIN, true
        );
        var auth = new UsernamePasswordAuthenticationToken(admin, null, admin.getAuthorities());

        mockMvc.perform(get("/api/v1/test/boom")
                .with(SecurityMockMvcRequestPostProcessors.authentication(auth)))
            .andExpect(status().isInternalServerError())
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
            .andExpect(jsonPath("$.detail").value("An unexpected internal error occurred."))
            .andExpect(content().string(not(containsString("IllegalStateException"))))
            .andExpect(content().string(not(containsString("Sensitive internal database detail"))));
        SecurityContextHolder.clearContext();
    }
}
