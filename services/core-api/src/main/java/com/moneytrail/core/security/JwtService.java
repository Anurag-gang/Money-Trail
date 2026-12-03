package com.moneytrail.core.security;

import com.moneytrail.core.config.JwtProperties;
import com.moneytrail.core.domain.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.annotation.PostConstruct;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.springframework.stereotype.Service;

@Service
public class JwtService {

    private static final int MIN_SECRET_BYTES = 32;

    private final JwtProperties jwtProperties;
    private SecretKey signingKey;

    public JwtService(JwtProperties jwtProperties) {
        this.jwtProperties = jwtProperties;
    }

    @PostConstruct
    void init() {
        String secret = jwtProperties.secret();
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES) {
            throw new IllegalStateException("JWT secret must be at least 32 bytes for HMAC-SHA signing.");
        }
        if (jwtProperties.expirationSeconds() <= 0) {
            throw new IllegalStateException("JWT expirationSeconds must be positive.");
        }
        this.signingKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
    }

    public String generateToken(User user) {
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(jwtProperties.expirationSeconds());
        return Jwts.builder()
            .id(UUID.randomUUID().toString())
            .subject(user.getId().toString())
            .issuer(jwtProperties.issuer())
            .issuedAt(Date.from(now))
            .expiration(Date.from(expiresAt))
            .claim("username", user.getUsername())
            .claim("role", user.getRole().getName().name())
            .signWith(signingKey, Jwts.SIG.HS256)
            .compact();
    }

    public JwtClaims parseAndValidate(String token) throws JwtException {
        Claims claims = Jwts.parser()
            .verifyWith(signingKey)
            .requireIssuer(jwtProperties.issuer())
            .build()
            .parseSignedClaims(token)
            .getPayload();

        String jti = claims.getId();
        String subject = claims.getSubject();
        String username = claims.get("username", String.class);
        String role = claims.get("role", String.class);
        Date issuedAt = claims.getIssuedAt();
        Date expiration = claims.getExpiration();

        if (jti == null || subject == null || username == null || role == null || expiration == null) {
            throw new JwtException("Missing required JWT claims.");
        }

        return new JwtClaims(
            jti,
            UUID.fromString(subject),
            username,
            role,
            issuedAt != null ? issuedAt.toInstant() : Instant.now(),
            expiration.toInstant()
        );
    }

    public long getExpirationSeconds() {
        return jwtProperties.expirationSeconds();
    }

    public record JwtClaims(
        String jti,
        UUID userId,
        String username,
        String role,
        Instant issuedAt,
        Instant expiresAt
    ) {}
}
