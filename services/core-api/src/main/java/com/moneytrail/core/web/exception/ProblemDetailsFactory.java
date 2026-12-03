package com.moneytrail.core.web.exception;

import java.net.URI;
import java.time.Instant;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Component;

@Component
public class ProblemDetailsFactory {

    public ProblemDetail create(
        HttpStatus status,
        String errorCode,
        String title,
        String detail,
        String instancePath
    ) {
        return create(status, errorCode, title, detail, instancePath, null);
    }

    public ProblemDetail create(
        HttpStatus status,
        String errorCode,
        String title,
        String detail,
        String instancePath,
        Map<String, String> fieldErrors
    ) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("https://moneytrail.local/errors/" + errorCode));
        problem.setTitle(title);
        if (instancePath != null && !instancePath.isBlank()) {
            problem.setInstance(URI.create(instancePath));
        }
        problem.setProperty("timestamp", Instant.now().toString());
        if (fieldErrors != null && !fieldErrors.isEmpty()) {
            problem.setProperty("errors", fieldErrors);
        }
        return problem;
    }
}
