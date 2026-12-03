package com.moneytrail.core.service;

import com.moneytrail.core.config.AppKafkaProperties;
import com.moneytrail.core.web.dto.HealthResponse;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class HealthService {

    private final JdbcTemplate jdbcTemplate;
    private final RedisConnectionFactory redisConnectionFactory;
    private final AppKafkaProperties kafkaProperties;
    private final String serviceVersion;

    public HealthService(
        JdbcTemplate jdbcTemplate,
        RedisConnectionFactory redisConnectionFactory,
        AppKafkaProperties kafkaProperties,
        @Value("${app.service.version:0.1.0}") String serviceVersion
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.redisConnectionFactory = redisConnectionFactory;
        this.kafkaProperties = kafkaProperties;
        this.serviceVersion = serviceVersion;
    }

    public HealthResponse checkHealth() {
        Map<String, Map<String, Object>> dependencies = new LinkedHashMap<>();
        boolean pgUp = checkPostgres(dependencies);
        boolean redisUp = checkRedis(dependencies);
        dependencies.put("kafka", Map.of(
            "status", "CONFIGURED",
            "bootstrapServers", kafkaProperties.bootstrapServers() != null ? kafkaProperties.bootstrapServers() : ""
        ));

        String overallStatus = (pgUp && redisUp) ? "UP" : "DEGRADED";
        return new HealthResponse(
            overallStatus,
            "core-api",
            serviceVersion,
            Instant.now(),
            dependencies
        );
    }

    private boolean checkPostgres(Map<String, Map<String, Object>> dependencies) {
        try {
            Integer result = jdbcTemplate.queryForObject("SELECT 1", Integer.class);
            boolean up = result != null && result == 1;
            dependencies.put("postgres", Map.of("status", up ? "UP" : "DOWN"));
            return up;
        } catch (Exception ex) {
            dependencies.put("postgres", Map.of("status", "DOWN"));
            return false;
        }
    }

    private boolean checkRedis(Map<String, Map<String, Object>> dependencies) {
        try (RedisConnection connection = redisConnectionFactory.getConnection()) {
            String pong = connection.ping();
            boolean up = "PONG".equalsIgnoreCase(pong);
            dependencies.put("redis", Map.of("status", up ? "UP" : "DOWN"));
            return up;
        } catch (Exception ex) {
            dependencies.put("redis", Map.of("status", "DOWN"));
            return false;
        }
    }
}
