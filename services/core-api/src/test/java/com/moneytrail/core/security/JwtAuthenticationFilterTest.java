package com.moneytrail.core.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.moneytrail.core.domain.RoleName;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

@ExtendWith(MockitoExtension.class)
class JwtAuthenticationFilterTest {

    private static final String STREAM_PATH = "/api/v1/stream/events";

    @Mock
    private JwtService jwtService;

    @Mock
    private TokenBlacklistService tokenBlacklistService;

    @Mock
    private CustomUserDetailsService userDetailsService;

    @Mock
    private RestAuthenticationEntryPoint authenticationEntryPoint;

    private JwtAuthenticationFilter filter;
    private UUID userId;
    private JwtService.JwtClaims claims;
    private UserPrincipal principal;

    @BeforeEach
    void setUp() {
        filter = new JwtAuthenticationFilter(
            jwtService,
            tokenBlacklistService,
            userDetailsService,
            authenticationEntryPoint
        );
        userId = UUID.randomUUID();
        claims = new JwtService.JwtClaims(
            "jti-1",
            userId,
            "analyst",
            RoleName.ANALYST.name(),
            Instant.now(),
            Instant.now().plusSeconds(60)
        );
        principal = new UserPrincipal(userId, "analyst", "analyst@example.com", "hash", RoleName.ANALYST, true);
    }

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void authenticatesFromTheAuthorizationHeaderOnAnyPath() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/accounts");
        request.addHeader("Authorization", "Bearer header-token");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();
        stubValidToken("header-token");

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).isNotNull();
        assertThat(SecurityContextHolder.getContext().getAuthentication().getPrincipal()).isEqualTo(principal);
    }

    @Test
    void acceptsAnAccessTokenQueryParameterOnTheStreamEndpoint() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", STREAM_PATH);
        request.setParameter("access_token", "query-token");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();
        stubValidToken("query-token");

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).isNotNull();
        assertThat(SecurityContextHolder.getContext().getAuthentication().getPrincipal()).isEqualTo(principal);
    }

    @Test
    void ignoresTheQueryParameterOnOtherPaths() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/accounts");
        request.setParameter("access_token", "query-token");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).isNotNull();
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        verify(jwtService, never()).parseAndValidate(any());
    }

    @Test
    void prefersTheHeaderWhenBothArePresent() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", STREAM_PATH);
        request.addHeader("Authorization", "Bearer header-token");
        request.setParameter("access_token", "query-token");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();
        stubValidToken("header-token");

        filter.doFilter(request, response, chain);

        verify(jwtService).parseAndValidate("header-token");
        verify(jwtService, never()).parseAndValidate("query-token");
    }

    @Test
    void rejectsAnEmptyQueryToken() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", STREAM_PATH);
        request.setParameter("access_token", "   ");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.getRequest()).isNull();
        verify(authenticationEntryPoint).commence(eq(request), eq(response), any());
    }

    private void stubValidToken(String token) {
        when(jwtService.parseAndValidate(token)).thenReturn(claims);
        when(tokenBlacklistService.isRevoked("jti-1")).thenReturn(false);
        when(userDetailsService.loadById(userId)).thenReturn(principal);
    }
}
