package com.moneytrail.core.stream;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.moneytrail.core.config.AppKafkaProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

/**
 * Publishes events to Kafka when the broker is configured, and falls back to the in-process fan-out
 * when Kafka is disabled or a send fails. Duplicate delivery is harmless because
 * {@link EventStreamService} de-duplicates by {@code eventId}.
 */
@Component
public class KafkaStreamEventPublisher implements StreamEventPublisher {

    private static final Logger log = LoggerFactory.getLogger(KafkaStreamEventPublisher.class);

    private final AppKafkaProperties kafkaProperties;
    private final EventStreamService streamService;
    private final ObjectProvider<KafkaTemplate<String, String>> kafkaTemplateProvider;
    private final ObjectMapper objectMapper;

    public KafkaStreamEventPublisher(
        AppKafkaProperties kafkaProperties,
        EventStreamService streamService,
        ObjectProvider<KafkaTemplate<String, String>> kafkaTemplateProvider,
        ObjectMapper objectMapper
    ) {
        this.kafkaProperties = kafkaProperties;
        this.streamService = streamService;
        this.kafkaTemplateProvider = kafkaTemplateProvider;
        this.objectMapper = objectMapper;
    }

    @Override
    public void publish(StreamEvent event) {
        if (event == null) {
            return;
        }
        KafkaTemplate<String, String> template = kafkaProperties.isEnabled()
            ? kafkaTemplateProvider.getIfAvailable()
            : null;
        if (template == null) {
            streamService.publishLocal(event);
            return;
        }

        String payload;
        try {
            payload = objectMapper.writeValueAsString(event);
        } catch (JsonProcessingException ex) {
            log.error("Unable to serialize stream event {}; delivering locally", event.eventId(), ex);
            streamService.publishLocal(event);
            return;
        }

        String key = event.aggregateId() == null || event.aggregateId().isBlank()
            ? event.eventId()
            : event.aggregateId();
        try {
            template.send(kafkaProperties.eventsTopic(), key, payload)
                .whenComplete((result, error) -> {
                    if (error != null) {
                        log.warn(
                            "Kafka publish failed for event {}; delivering locally",
                            event.eventId(),
                            error
                        );
                        streamService.publishLocal(event);
                    }
                });
        } catch (RuntimeException ex) {
            log.warn("Kafka publish threw for event {}; delivering locally", event.eventId(), ex);
            streamService.publishLocal(event);
        }
    }
}
