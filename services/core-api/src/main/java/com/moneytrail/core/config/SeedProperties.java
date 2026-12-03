package com.moneytrail.core.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.seed")
public record SeedProperties(
    boolean demoUsers,
    String adminPassword,
    String investigatorPassword,
    String analystPassword
) {}
