package com.moneytrail.core.stream;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Server-Sent Events endpoint consumed by the web Command Center.
 *
 * <p>Browsers send {@code Last-Event-ID} automatically on reconnect. The same cursor can be passed as
 * {@code ?lastEventId=} for non-EventSource clients. Authentication accepts the usual
 * {@code Authorization: Bearer} header or, because EventSource cannot set headers, an
 * {@code access_token} query parameter handled by the JWT filter.</p>
 */
@RestController
@RequestMapping("/api/v1/stream")
public class StreamController {

    private final EventStreamService streamService;

    public StreamController(EventStreamService streamService) {
        this.streamService = streamService;
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter events(
        @RequestHeader(name = "Last-Event-ID", required = false) String lastEventIdHeader,
        @RequestParam(name = "lastEventId", required = false) String lastEventIdParam,
        HttpServletResponse response
    ) {
        String cursor = StringUtils.hasText(lastEventIdHeader) ? lastEventIdHeader : lastEventIdParam;
        // Proxies must not buffer or transform an event stream.
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-cache, no-transform");
        response.setHeader("X-Accel-Buffering", "no");
        return streamService.register(cursor);
    }
}
