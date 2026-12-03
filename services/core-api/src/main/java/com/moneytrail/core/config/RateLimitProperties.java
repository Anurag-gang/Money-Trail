package com.moneytrail.core.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.rate-limit")
public record RateLimitProperties(
    boolean enabled,
    int authPerMinute,
    int publicPerMinute,
    int apiPerMinute,
    List<String> trustedProxies
) {
    public RateLimitProperties {
        trustedProxies = trustedProxies == null
            ? List.of()
            : trustedProxies.stream()
                .filter(entry -> entry != null && !entry.isBlank())
                .map(String::trim)
                .toList();
    }
}
