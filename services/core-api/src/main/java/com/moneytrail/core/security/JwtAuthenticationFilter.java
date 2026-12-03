package com.moneytrail.core.security;

import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    public static final String REQUEST_ATTR_JWT_CLAIMS = "moneytrail.jwt.claims";
    private static final String BEARER_PREFIX = "Bearer ";
    /** EventSource cannot set an Authorization header, so this endpoint also accepts a query token. */
    private static final String STREAM_EVENTS_PATH = "/api/v1/stream/events";

    private final JwtService jwtService;
    private final TokenBlacklistService tokenBlacklistService;
    private final CustomUserDetailsService userDetailsService;
    private final RestAuthenticationEntryPoint authenticationEntryPoint;

    public JwtAuthenticationFilter(
        JwtService jwtService,
        TokenBlacklistService tokenBlacklistService,
        CustomUserDetailsService userDetailsService,
        RestAuthenticationEntryPoint authenticationEntryPoint
    ) {
        this.jwtService = jwtService;
        this.tokenBlacklistService = tokenBlacklistService;
        this.userDetailsService = userDetailsService;
        this.authenticationEntryPoint = authenticationEntryPoint;
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String token = extractToken(request);
        if (token == null) {
            filterChain.doFilter(request, response);
            return;
        }

        if (token.isEmpty()) {
            SecurityContextHolder.clearContext();
            authenticationEntryPoint.commence(request, response, new BadCredentialsException("Empty bearer token"));
            return;
        }

        try {
            JwtService.JwtClaims claims = jwtService.parseAndValidate(token);
            if (tokenBlacklistService.isRevoked(claims.jti())) {
                SecurityContextHolder.clearContext();
                authenticationEntryPoint.commence(
                    request,
                    response,
                    new BadCredentialsException("Token has been revoked")
                );
                return;
            }

            UserPrincipal principal = userDetailsService.loadById(claims.userId());
            if (!principal.isEnabled()) {
                SecurityContextHolder.clearContext();
                authenticationEntryPoint.commence(
                    request,
                    response,
                    new BadCredentialsException("User account is disabled")
                );
                return;
            }

            UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities());
            authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
            SecurityContextHolder.getContext().setAuthentication(authentication);
            request.setAttribute(REQUEST_ATTR_JWT_CLAIMS, claims);

            filterChain.doFilter(request, response);
        } catch (JwtException | UsernameNotFoundException | IllegalArgumentException ex) {
            SecurityContextHolder.clearContext();
            authenticationEntryPoint.commence(
                request,
                response,
                new BadCredentialsException("Invalid authentication token", ex)
            );
        }
    }

    private String extractToken(HttpServletRequest request) {
        String authHeader = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authHeader != null) {
            if (!authHeader.startsWith(BEARER_PREFIX)) {
                return null;
            }
            return authHeader.substring(BEARER_PREFIX.length()).trim();
        }
        if (STREAM_EVENTS_PATH.equals(request.getRequestURI())) {
            String queryToken = request.getParameter("access_token");
            if (queryToken != null) {
                return queryToken.trim();
            }
        }
        return null;
    }
}
