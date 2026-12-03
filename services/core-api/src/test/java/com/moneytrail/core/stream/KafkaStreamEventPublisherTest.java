package com.moneytrail.core.stream;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.moneytrail.core.config.AppKafkaProperties;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;

@ExtendWith(MockitoExtension.class)
class KafkaStreamEventPublisherTest {

    @Mock
    private EventStreamService streamService;

    @Mock
    private ObjectProvider<KafkaTemplate<String, String>> kafkaTemplateProvider;

    @Mock
    private KafkaTemplate<String, String> kafkaTemplate;

    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    private StreamEvent event;

    @BeforeEach
    void setUp() {
        event = StreamEvent.of("transaction.created", "transaction", "txn-1", "HIGH", Map.of("amount", 10));
    }

    @Test
    void publishesLocallyWhenKafkaIsDisabled() {
        KafkaStreamEventPublisher publisher = publisher(false);

        publisher.publish(event);

        verify(streamService).publishLocal(event);
        verifyNoInteractions(kafkaTemplateProvider);
    }

    @Test
    void publishesLocallyWhenNoKafkaTemplateIsAvailable() {
        KafkaStreamEventPublisher publisher = publisher(true);
        when(kafkaTemplateProvider.getIfAvailable()).thenReturn(null);

        publisher.publish(event);

        verify(streamService).publishLocal(event);
    }

    @Test
    void sendsThroughKafkaWhenAvailable() {
        KafkaStreamEventPublisher publisher = publisher(true);
        when(kafkaTemplateProvider.getIfAvailable()).thenReturn(kafkaTemplate);
        SendResult<String, String> result = mock(SendResult.class);
        when(kafkaTemplate.send(eq("moneytrail.events"), eq("txn-1"), anyString()))
            .thenReturn(CompletableFuture.completedFuture(result));

        publisher.publish(event);

        verify(kafkaTemplate).send(eq("moneytrail.events"), eq("txn-1"), anyString());
        verify(streamService, never()).publishLocal(event);
    }

    @Test
    void fallsBackToLocalDeliveryWhenTheKafkaSendFails() {
        KafkaStreamEventPublisher publisher = publisher(true);
        when(kafkaTemplateProvider.getIfAvailable()).thenReturn(kafkaTemplate);
        when(kafkaTemplate.send(eq("moneytrail.events"), eq("txn-1"), anyString()))
            .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("broker down")));

        publisher.publish(event);

        verify(streamService).publishLocal(event);
    }

    @Test
    void usesTheEventIdAsKeyWhenThereIsNoAggregateId() {
        KafkaStreamEventPublisher publisher = publisher(true);
        when(kafkaTemplateProvider.getIfAvailable()).thenReturn(kafkaTemplate);
        when(kafkaTemplate.send(eq("moneytrail.events"), eq(event.eventId()), anyString()))
            .thenReturn(CompletableFuture.completedFuture(null));
        StreamEvent withoutAggregate = new StreamEvent(
            event.eventId(),
            event.type(),
            event.occurredAt(),
            null,
            null,
            event.severity(),
            event.payload()
        );

        publisher.publish(withoutAggregate);

        verify(kafkaTemplate).send(eq("moneytrail.events"), eq(event.eventId()), anyString());
    }

    private KafkaStreamEventPublisher publisher(boolean enabled) {
        AppKafkaProperties properties = new AppKafkaProperties("localhost:9092", "moneytrail", enabled);
        return new KafkaStreamEventPublisher(properties, streamService, kafkaTemplateProvider, objectMapper);
    }
}
