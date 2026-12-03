package com.moneytrail.core.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.moneytrail.core.config.JwtProperties;
import com.moneytrail.core.domain.Role;
import com.moneytrail.core.domain.RoleName;
import com.moneytrail.core.domain.User;
import com.moneytrail.core.repository.RoleRepository;
import com.moneytrail.core.repository.UserRepository;
import com.moneytrail.core.security.JwtService;
import com.moneytrail.core.security.TokenBlacklistService;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.web.dto.AuthResponse;
import com.moneytrail.core.web.dto.LoginRequest;
import com.moneytrail.core.web.dto.RegisterRequest;
import com.moneytrail.core.web.exception.ApiConflictException;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

@ExtendWith(MockitoExtension.class)
class AuthServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RoleRepository roleRepository;

    @Mock
    private TokenBlacklistService tokenBlacklistService;

    @Mock
    private AuditLogService auditLogService;

    private PasswordEncoder passwordEncoder;
    private JwtService jwtService;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        passwordEncoder = new BCryptPasswordEncoder(4);
        jwtService = new JwtService(new JwtProperties(
            "unit-test-jwt-secret-with-more-than-sixty-four-characters-for-hs256-signing",
            3600,
            "moneytrail-core-api"
        ));
        try {
            var init = JwtService.class.getDeclaredMethod("init");
            init.setAccessible(true);
            init.invoke(jwtService);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        authService = new AuthService(
            userRepository,
            roleRepository,
            passwordEncoder,
            jwtService,
            tokenBlacklistService,
            auditLogService
        );
    }

    @Test
    void registerAssignsAnalystRoleHashesPasswordAndAudits() {
        Role analystRole = new Role();
        analystRole.setId(UUID.randomUUID());
        analystRole.setName(RoleName.ANALYST);
        analystRole.setDisplayName("Analyst");

        when(userRepository.existsByUsernameIgnoreCase("alice")).thenReturn(false);
        when(userRepository.existsByEmailIgnoreCase("alice@example.com")).thenReturn(false);
        when(roleRepository.findByName(RoleName.ANALYST)).thenReturn(Optional.of(analystRole));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            u.setId(UUID.randomUUID());
            return u;
        });

        AuthResponse response = authService.register(
            new RegisterRequest("alice", "Alice@Example.com", "StrongPass!123", "Alice Tester"),
            "127.0.0.1",
            "JUnit"
        );

        assertThat(response.tokenType()).isEqualTo("Bearer");
        assertThat(response.accessToken()).isNotBlank();
        assertThat(response.user().role()).isEqualTo("ANALYST");
        assertThat(response.user().email()).isEqualTo("alice@example.com");

        verify(userRepository).save(argThat(saved ->
            !saved.getPasswordHash().equals("StrongPass!123")
                && passwordEncoder.matches("StrongPass!123", saved.getPasswordHash())
                && saved.getRole().getName() == RoleName.ANALYST
        ));
        verify(auditLogService).record(argThat(cmd ->
            "REGISTER".equals(cmd.action()) && "SUCCESS".equals(cmd.outcome())
        ));
    }

    @Test
    void registerRejectsDuplicateUsername() {
        when(userRepository.existsByUsernameIgnoreCase("alice")).thenReturn(true);

        assertThatThrownBy(() -> authService.register(
            new RegisterRequest("alice", "alice@example.com", "StrongPass!123", null),
            "127.0.0.1",
            "JUnit"
        )).isInstanceOf(ApiConflictException.class);
    }

    @Test
    void loginRejectsInvalidPasswordAndLogsAuditWithoutPasswordLeak() {
        Role role = new Role();
        role.setName(RoleName.ANALYST);
        User user = new User();
        user.setId(UUID.randomUUID());
        user.setUsername("bob");
        user.setEmail("bob@example.com");
        user.setPasswordHash(passwordEncoder.encode("CorrectPass!123"));
        user.setRole(role);
        user.setActive(true);

        when(userRepository.findByUsernameIgnoreCase("bob")).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> authService.login(
            new LoginRequest("bob", "WrongSecret!999"),
            "10.0.0.5",
            "JUnit"
        )).isInstanceOf(BadCredentialsException.class);

        verify(auditLogService).recordIndependent(argThat(cmd ->
            "LOGIN_FAILED".equals(cmd.action())
                && "FAILURE".equals(cmd.outcome())
                && !cmd.details().toString().contains("WrongSecret!999")
        ));
    }

    @Test
    void logoutRevokesJtiAndRecordsAudit() {
        UUID userId = UUID.randomUUID();
        UserPrincipal principal = new UserPrincipal(userId, "bob", "bob@example.com", "hash", RoleName.ANALYST, true);
        Instant exp = Instant.now().plusSeconds(1800);
        JwtService.JwtClaims claims = new JwtService.JwtClaims(
            "jti-123", userId, "bob", "ANALYST", Instant.now(), exp
        );

        authService.logout(principal, claims, "127.0.0.1", "JUnit");

        verify(tokenBlacklistService).revokeToken("jti-123", exp);
        verify(auditLogService).record(argThat(cmd -> "LOGOUT".equals(cmd.action())));
    }
}
