package com.moneytrail.core.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.internal")
public record AppInternalProperties(
    String serviceToken,
    String intelligenceApiUrl
) {}
