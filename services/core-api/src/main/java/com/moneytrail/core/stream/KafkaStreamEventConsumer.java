package com.moneytrail.core.stream;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/** Consumes the Kafka event topic and hands each event to the SSE fan-out. */
@Component
@ConditionalOnProperty(prefix = "app.kafka", name = "enabled", havingValue = "true", matchIfMissing = true)
public class KafkaStreamEventConsumer {

    private static final Logger log = LoggerFactory.getLogger(KafkaStreamEventConsumer.class);

    private final EventStreamService streamService;
    private final ObjectMapper objectMapper;

    public KafkaStreamEventConsumer(EventStreamService streamService, ObjectMapper objectMapper) {
        this.streamService = streamService;
        this.objectMapper = objectMapper;
    }

    @KafkaListener(
        topics = "${app.kafka.topic-prefix}.events",
        groupId = "${spring.kafka.consumer.group-id:moneytrail-core-api}"
    )
    public void onEvent(ConsumerRecord<String, String> record) {
        if (record == null || record.value() == null) {
            return;
        }
        try {
            StreamEvent event = objectMapper.readValue(record.value(), StreamEvent.class);
            streamService.publishLocal(event);
        } catch (JsonProcessingException ex) {
            log.warn(
                "Discarding malformed stream event at {}-{}@{}",
                record.topic(),
                record.partition(),
                record.offset(),
                ex
            );
        }
    }
}
