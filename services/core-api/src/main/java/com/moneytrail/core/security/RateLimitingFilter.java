package com.moneytrail.core.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.moneytrail.core.config.RateLimitProperties;
import com.moneytrail.core.web.exception.ProblemDetailsFactory;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.distributed.proxy.ProxyManager;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.web.filter.OncePerRequestFilter;

public class RateLimitingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RateLimitingFilter.class);

    private final ProxyManager<String> proxyManager;
    private final RateLimitProperties rateLimitProperties;
    private final ProblemDetailsFactory problemDetailsFactory;
    private final ObjectMapper objectMapper;
    private final ClientIpResolver clientIpResolver;

    public RateLimitingFilter(
        ProxyManager<String> proxyManager,
        RateLimitProperties rateLimitProperties,
        ProblemDetailsFactory problemDetailsFactory,
        ObjectMapper objectMapper
    ) {
        this.proxyManager = proxyManager;
        this.rateLimitProperties = rateLimitProperties;
        this.problemDetailsFactory = problemDetailsFactory;
        this.objectMapper = objectMapper;
        this.clientIpResolver = new ClientIpResolver(rateLimitProperties.trustedProxies());
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return "OPTIONS".equalsIgnoreCase(request.getMethod())
            || "/api/v1/health".equals(path)
            || path.startsWith("/actuator/");
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String path = request.getRequestURI();
        String clientIp = resolveClientIp(request);

        String bucketKey;
        int limitPerMinute;
        if ("/api/v1/auth/login".equals(path) || "/api/v1/auth/register".equals(path)) {
            bucketKey = "rl:auth:" + clientIp;
            limitPerMinute = Math.max(1, rateLimitProperties.authPerMinute());
        } else if (path.startsWith("/api/v1/public/")) {
            bucketKey = "rl:public:" + clientIp;
            limitPerMinute = Math.max(1, rateLimitProperties.publicPerMinute());
        } else {
            bucketKey = "rl:api:" + clientIp;
            limitPerMinute = Math.max(1, rateLimitProperties.apiPerMinute());
        }

        Supplier<BucketConfiguration> configSupplier = () -> BucketConfiguration.builder()
            .addLimit(Bandwidth.builder()
                .capacity(limitPerMinute)
                .refillGreedy(limitPerMinute, Duration.ofMinutes(1))
                .build())
            .build();

        ConsumptionProbe probe = proxyManager.builder()
            .build(bucketKey, configSupplier)
            .tryConsumeAndReturnRemaining(1);

        if (probe.isConsumed()) {
            response.setHeader("X-RateLimit-Remaining", String.valueOf(probe.getRemainingTokens()));
            filterChain.doFilter(request, response);
            return;
        }

        long retryAfterSeconds = Math.max(1L, TimeUnit.NANOSECONDS.toSeconds(probe.getNanosToWaitForRefill()));
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.setHeader("Retry-After", String.valueOf(retryAfterSeconds));
        response.setHeader("X-RateLimit-Remaining", "0");

        ProblemDetail problem = problemDetailsFactory.create(
            HttpStatus.TOO_MANY_REQUESTS,
            "rate-limit-exceeded",
            "Too Many Requests",
            "Rate limit exceeded. Please retry after " + retryAfterSeconds + " seconds.",
            path
        );
        objectMapper.writeValue(response.getOutputStream(), problem);
    }

    /**
     * Resolves the client IP through {@link ClientIpResolver}: the direct peer address is
     * used unless it is an explicitly trusted proxy, in which case the right-most
     * untrusted hop of {@code X-Forwarded-For} is used. Untrusted clients cannot spoof
     * the header to obtain a fresh bucket.
     */
    private String resolveClientIp(HttpServletRequest request) {
        return clientIpResolver.resolve(request);
    }
}
