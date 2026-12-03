package com.moneytrail.core.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.moneytrail.core.config.JwtProperties;
import com.moneytrail.core.domain.Role;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.domain.User;
import io.jsonwebtoken.JwtException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class JwtServiceTest {

    private static final String VALID_SECRET =
        "unit-test-jwt-secret-with-more-than-sixty-four-characters-for-hs256-signing";

    private User sampleUser() {
        Role role = new Role();
        role.setId(UUID.randomUUID());
        role.setName(RoleName.INVESTIGATOR);
        role.setDisplayName("Financial Investigator");

        User user = new User();
        user.setId(UUID.randomUUID());
        user.setUsername("inv_tester");
        user.setEmail("inv@moneytrail.local");
        user.setRole(role);
        user.setActive(true);
        return user;
    }

    @Test
    void generateAndParseTokenRoundTripPreservesClaims() {
        JwtService service = new JwtService(new JwtProperties(VALID_SECRET, 3600, "moneytrail-core-api"));
        service.init();

        User user = sampleUser();
        String token = service.generateToken(user);
        JwtService.JwtClaims claims = service.parseAndValidate(token);

        assertThat(claims.jti()).isNotBlank();
        assertThat(claims.userId()).isEqualTo(user.getId());
        assertThat(claims.username()).isEqualTo("inv_tester");
        assertThat(claims.role()).isEqualTo("INVESTIGATOR");
        assertThat(claims.expiresAt()).isAfter(claims.issuedAt());
    }

    @Test
    void parseAndValidateRejectsTamperedToken() {
        JwtService service = new JwtService(new JwtProperties(VALID_SECRET, 3600, "moneytrail-core-api"));
        service.init();

        String token = service.generateToken(sampleUser());
        String tampered = token.substring(0, token.length() - 4) + "AAAA";

        assertThatThrownBy(() -> service.parseAndValidate(tampered))
            .isInstanceOf(JwtException.class);
    }

    @Test
    void parseAndValidateRejectsExpiredToken() throws InterruptedException {
        JwtService service = new JwtService(new JwtProperties(VALID_SECRET, 1, "moneytrail-core-api"));
        service.init();

        String token = service.generateToken(sampleUser());
        Thread.sleep(1150L);

        assertThatThrownBy(() -> service.parseAndValidate(token))
            .isInstanceOf(JwtException.class);
    }

    @Test
    void initRejectsShortSecretBelow32Bytes() {
        JwtService service = new JwtService(new JwtProperties("too-short-secret", 3600, "moneytrail-core-api"));

        assertThatThrownBy(service::init)
            .isInstanceOf(IllegalStateException.class)
            .hasMessageContaining("at least 32 bytes");
    }
}
