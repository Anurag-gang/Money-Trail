package com.moneytrail.core.web.controller;

import com.moneytrail.core.repository.TransactionFilter;
import com.moneytrail.core.service.DatasetFormat;
import com.moneytrail.core.service.TransactionService;
import com.moneytrail.core.web.dto.BatchTransactionRequest;
import com.moneytrail.core.web.dto.BatchTransactionResponse;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.dto.TransactionImportResult;
import com.moneytrail.core.web.dto.TransactionRequest;
import com.moneytrail.core.web.dto.TransactionResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import jakarta.validation.Valid;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/transactions")
public class TransactionController {

    private final TransactionService transactionService;

    public TransactionController(TransactionService transactionService) {
        this.transactionService = transactionService;
    }

    @GetMapping
    public ResponseEntity<PageResponse<TransactionResponse>> list(
        @RequestParam(required = false) String search,
        @RequestParam(required = false) String status,
        @RequestParam(required = false) String txType,
        @RequestParam(required = false) String channel,
        @RequestParam(required = false) Boolean flagged,
        @RequestParam(required = false) Boolean synthetic,
        @RequestParam(required = false) String scenarioId,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "50") int size,
        @RequestParam(defaultValue = "txTimestamp") String sort,
        @RequestParam(defaultValue = "desc") String direction
    ) {
        TransactionFilter filter = new TransactionFilter(
            search, status, txType, channel, flagged, synthetic, scenarioId
        );
        return ResponseEntity.ok(transactionService.list(filter, page, size, sort, direction));
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<TransactionResponse> create(@Valid @RequestBody TransactionRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(transactionService.create(request));
    }

    @PostMapping(value = "/batch", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<BatchTransactionResponse> createBatch(
        @Valid @RequestBody BatchTransactionRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(transactionService.createBatch(request));
    }

    @GetMapping("/{id}")
    public ResponseEntity<TransactionResponse> get(@PathVariable java.util.UUID id) {
        return ResponseEntity.ok(transactionService.get(id));
    }

    @GetMapping(value = "/export", produces = "text/csv")
    public ResponseEntity<String> export(
        @RequestParam(required = false) String search,
        @RequestParam(required = false) String status,
        @RequestParam(required = false) String txType,
        @RequestParam(required = false) String channel,
        @RequestParam(required = false) Boolean flagged,
        @RequestParam(required = false) Boolean synthetic,
        @RequestParam(required = false) String scenarioId,
        @RequestParam(defaultValue = "txTimestamp") String sort,
        @RequestParam(defaultValue = "desc") String direction
    ) {
        TransactionFilter filter = new TransactionFilter(
            search, status, txType, channel, flagged, synthetic, scenarioId
        );
        String csv = transactionService.exportCsv(filter, sort, direction);
        String filename = "transactions-" + LocalDate.now() + ".csv";
        return ResponseEntity.ok()
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
            .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
            .body(csv);
    }

    @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<TransactionImportResult> importCsv(@RequestParam("file") MultipartFile file) {
        try (InputStream inputStream = requireFile(file)) {
            return ResponseEntity.ok(transactionService.importCsv(inputStream));
        } catch (IOException ex) {
            throw new ApiBadRequestException("Unable to read uploaded file.");
        }
    }

    @PostMapping(value = "/import/dataset", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<TransactionImportResult> importDataset(
        @RequestParam("format") String format,
        @RequestParam("file") MultipartFile file,
        @RequestParam(value = "alerts", required = false) MultipartFile alerts
    ) {
        DatasetFormat datasetFormat;
        try {
            datasetFormat = DatasetFormat.valueOf(format.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new ApiBadRequestException("Unsupported dataset format: " + format);
        }
        try (
            InputStream inputStream = requireFile(file);
            InputStream alertsStream = alerts == null || alerts.isEmpty() ? null : alerts.getInputStream()
        ) {
            return ResponseEntity.ok(transactionService.importDataset(datasetFormat, inputStream, alertsStream));
        } catch (IOException ex) {
            throw new ApiBadRequestException("Unable to read uploaded file.");
        }
    }

    private static InputStream requireFile(MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new ApiBadRequestException("Uploaded file is empty.");
        }
        return file.getInputStream();
    }
}
