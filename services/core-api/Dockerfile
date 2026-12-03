# =============================================================================
# MONEY TRAIL — Core API (Java 21 + Spring Boot 3.4.x)
# Multi-stage build with non-root runtime user and BusyBox wget healthcheck
# =============================================================================

FROM maven:3.9-eclipse-temurin-21-alpine AS builder

WORKDIR /build

# Copy build descriptor first for Docker layer caching of Maven dependencies
COPY pom.xml ./
RUN mvn -B -ntp dependency:go-offline

# Copy application & migration sources and package executable Spring Boot JAR
COPY src ./src
RUN mvn -B -ntp package -DskipTests \
    && cp target/*.jar /build/app.jar

FROM eclipse-temurin:21-jre-alpine AS runtime

RUN addgroup --gid 10001 -S appgroup \
    && adduser --uid 10001 -S -G appgroup -H -s /sbin/nologin appuser

WORKDIR /app

COPY --from=builder --chown=10001:10001 /build/app.jar /app/app.jar

USER appuser

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=45s --retries=8 \
    CMD ["sh", "-c", "wget -qO- http://127.0.0.1:8080/api/v1/health >/dev/null 2>&1 || exit 1"]

ENTRYPOINT ["java", "-Djava.security.egd=file:/dev/./urandom", "-jar", "/app/app.jar"]
