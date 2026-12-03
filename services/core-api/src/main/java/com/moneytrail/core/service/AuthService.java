package com.moneytrail.core.service;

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
import com.moneytrail.core.web.dto.UserProfileResponse;
import com.moneytrail.core.web.exception.ApiConflictException;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final TokenBlacklistService tokenBlacklistService;
    private final AuditLogService auditLogService;

    public AuthService(
        UserRepository userRepository,
        RoleRepository roleRepository,
        PasswordEncoder passwordEncoder,
        JwtService jwtService,
        TokenBlacklistService tokenBlacklistService,
        AuditLogService auditLogService
    ) {
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.tokenBlacklistService = tokenBlacklistService;
        this.auditLogService = auditLogService;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request, String ipAddress, String userAgent) {
        String normalizedUsername = request.username().trim();
        String normalizedEmail = request.email().trim().toLowerCase();

        if (userRepository.existsByUsernameIgnoreCase(normalizedUsername)) {
            throw new ApiConflictException("Username is already taken.");
        }
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new ApiConflictException("Email is already registered.");
        }

        Role analystRole = roleRepository.findByName(RoleName.ANALYST)
            .orElseThrow(() -> new IllegalStateException("Required ANALYST role is missing from database."));

        User user = new User();
        user.setUsername(normalizedUsername);
        user.setEmail(normalizedEmail);
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setFullName(request.fullName() != null && !request.fullName().isBlank() ? request.fullName().trim() : null);
        user.setRole(analystRole);
        user.setActive(true);
        user.setSynthetic(false);

        User saved = userRepository.save(user);

        auditLogService.record(new AuditLogService.AuditCommand(
            saved.getId(),
            saved.getUsername(),
            saved.getRole().getName().name(),
            "REGISTER",
            "USER",
            saved.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("assignedRole", RoleName.ANALYST.name())
        ));

        String token = jwtService.generateToken(saved);
        return new AuthResponse(token, "Bearer", jwtService.getExpirationSeconds(), toProfile(saved));
    }

    @Transactional
    public AuthResponse login(LoginRequest request, String ipAddress, String userAgent) {
        String identifier = request.usernameOrEmail().trim();
        User user = userRepository.findByUsernameIgnoreCase(identifier)
            .or(() -> userRepository.findByEmailIgnoreCase(identifier))
            .orElse(null);

        if (user == null || !user.isActive() || !passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            auditLogService.recordIndependent(new AuditLogService.AuditCommand(
                user != null ? user.getId() : null,
                identifier,
                user != null ? user.getRole().getName().name() : null,
                "LOGIN_FAILED",
                "AUTH_SESSION",
                identifier,
                "FAILURE",
                ipAddress,
                userAgent,
                Map.of("reason", "invalid_credentials_or_inactive")
            ));
            throw new BadCredentialsException("Invalid credentials.");
        }

        user.setLastLoginAt(Instant.now());
        User saved = userRepository.save(user);

        auditLogService.record(new AuditLogService.AuditCommand(
            saved.getId(),
            saved.getUsername(),
            saved.getRole().getName().name(),
            "LOGIN",
            "AUTH_SESSION",
            saved.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("role", saved.getRole().getName().name())
        ));

        String token = jwtService.generateToken(saved);
        return new AuthResponse(token, "Bearer", jwtService.getExpirationSeconds(), toProfile(saved));
    }

    @Transactional
    public void logout(
        UserPrincipal principal,
        JwtService.JwtClaims claims,
        String ipAddress,
        String userAgent
    ) {
        if (claims != null) {
            tokenBlacklistService.revokeToken(claims.jti(), claims.expiresAt());
        }
        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : null,
            principal != null ? principal.getRole().name() : null,
            "LOGOUT",
            "AUTH_SESSION",
            claims != null ? claims.jti() : null,
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("revoked", claims != null)
        ));
    }

    @Transactional(readOnly = true)
    public UserProfileResponse getProfile(UUID userId) {
        User user = userRepository.findById(userId)
            .orElseThrow(() -> new UsernameNotFoundException("User not found"));
        return toProfile(user);
    }

    private UserProfileResponse toProfile(User user) {
        return new UserProfileResponse(
            user.getId(),
            user.getUsername(),
            user.getEmail(),
            user.getFullName(),
            user.getRole().getName().name(),
            user.isActive(),
            user.getLastLoginAt(),
            user.getCreatedAt()
        );
    }
}
