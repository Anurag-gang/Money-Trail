package com.moneytrail.core.service;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Investigation;
import com.moneytrail.core.domain.InvestigationAccount;
import com.moneytrail.core.domain.InvestigationEvent;
import com.moneytrail.core.domain.InvestigationNote;
import com.moneytrail.core.domain.InvestigationTransaction;
import com.moneytrail.core.domain.Transaction;
import com.moneytrail.core.domain.User;
import com.moneytrail.core.repository.AccountRepository;
import com.moneytrail.core.repository.InvestigationAccountRepository;
import com.moneytrail.core.repository.InvestigationEventRepository;
import com.moneytrail.core.repository.InvestigationNoteRepository;
import com.moneytrail.core.repository.InvestigationRepository;
import com.moneytrail.core.repository.InvestigationTransactionRepository;
import com.moneytrail.core.repository.TransactionRepository;
import com.moneytrail.core.repository.UserRepository;
import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.web.dto.CaseDetailResponse;
import com.moneytrail.core.web.dto.CaseEvidenceRequest;
import com.moneytrail.core.web.dto.CaseNoteRequest;
import com.moneytrail.core.web.dto.CaseRequest;
import com.moneytrail.core.web.dto.CaseResponse;
import com.moneytrail.core.web.dto.CaseStatusUpdateRequest;
import com.moneytrail.core.web.dto.PageResponse;
import com.moneytrail.core.web.exception.ApiBadRequestException;
import com.moneytrail.core.web.exception.ApiConflictException;
import com.moneytrail.core.web.exception.ApiNotFoundException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CaseService {

    private static final Set<String> PRIORITIES = Set.of("LOW", "MEDIUM", "HIGH", "CRITICAL");
    private static final Set<String> STATUSES = Set.of("OPEN", "UNDER_REVIEW", "ESCALATED", "RESOLVED", "CLOSED");
    private static final Map<String, Set<String>> ALLOWED_TRANSITIONS = Map.of(
        "OPEN", Set.of("UNDER_REVIEW"),
        "UNDER_REVIEW", Set.of("ESCALATED", "RESOLVED"),
        "ESCALATED", Set.of("UNDER_REVIEW", "RESOLVED"),
        "RESOLVED", Set.of("CLOSED", "UNDER_REVIEW"),
        "CLOSED", Set.of()
    );

    private final InvestigationRepository investigationRepository;
    private final AccountRepository accountRepository;
    private final TransactionRepository transactionRepository;
    private final InvestigationAccountRepository investigationAccountRepository;
    private final InvestigationTransactionRepository investigationTransactionRepository;
    private final InvestigationNoteRepository investigationNoteRepository;
    private final InvestigationEventRepository investigationEventRepository;
    private final UserRepository userRepository;
    private final AuditLogService auditLogService;

    public CaseService(
        InvestigationRepository investigationRepository,
        AccountRepository accountRepository,
        TransactionRepository transactionRepository,
        InvestigationAccountRepository investigationAccountRepository,
        InvestigationTransactionRepository investigationTransactionRepository,
        InvestigationNoteRepository investigationNoteRepository,
        InvestigationEventRepository investigationEventRepository,
        UserRepository userRepository,
        AuditLogService auditLogService
    ) {
        this.investigationRepository = investigationRepository;
        this.accountRepository = accountRepository;
        this.transactionRepository = transactionRepository;
        this.investigationAccountRepository = investigationAccountRepository;
        this.investigationTransactionRepository = investigationTransactionRepository;
        this.investigationNoteRepository = investigationNoteRepository;
        this.investigationEventRepository = investigationEventRepository;
        this.userRepository = userRepository;
        this.auditLogService = auditLogService;
    }

    @Transactional(readOnly = true)
    public PageResponse<CaseResponse> list(String status, int page, int size) {
        Pageable pageable = PageRequest.of(
            Math.max(0, page),
            Math.min(Math.max(1, size), 200),
            Sort.by(Sort.Direction.DESC, "createdAt")
        );
        Page<Investigation> result = (status != null && !status.isBlank())
            ? investigationRepository.findByStatusIgnoreCase(status.trim(), pageable)
            : investigationRepository.findAll(pageable);
        return PageResponse.from(result.map(this::toResponse));
    }

    @Transactional(readOnly = true)
    public CaseDetailResponse getDetail(UUID id) {
        Investigation investigation = investigationRepository.findById(id)
            .orElseThrow(() -> new ApiNotFoundException("Investigation case not found."));

        List<CaseDetailResponse.NoteItem> notes = investigationNoteRepository
            .findByInvestigationIdOrderByCreatedAtDesc(id).stream()
            .map(n -> new CaseDetailResponse.NoteItem(
                n.getId(),
                n.getContent(),
                n.getNoteType(),
                n.getAuthor() != null ? n.getAuthor().getUsername() : "system",
                n.getCreatedAt()
            ))
            .toList();

        List<CaseDetailResponse.AccountItem> accounts = investigationAccountRepository
            .findByInvestigationIdOrderByCreatedAtDesc(id).stream()
            .map(ia -> new CaseDetailResponse.AccountItem(
                ia.getId(),
                ia.getAccount().getId(),
                ia.getAccount().getAccountNumber(),
                ia.getRoleInCase(),
                ia.getAccount().getRiskTier(),
                ia.getAccount().getRiskScore(),
                ia.getNotes(),
                ia.getCreatedAt()
            ))
            .toList();

        List<CaseDetailResponse.TransactionItem> transactions = investigationTransactionRepository
            .findByInvestigationIdOrderByCreatedAtDesc(id).stream()
            .map(it -> new CaseDetailResponse.TransactionItem(
                it.getId(),
                it.getTransaction().getId(),
                it.getTransaction().getSenderAccount().getAccountNumber(),
                it.getTransaction().getReceiverAccount().getAccountNumber(),
                it.getTransaction().getAmount(),
                it.getTransaction().getCurrency(),
                it.getEvidenceTag(),
                it.getNotes(),
                it.getCreatedAt()
            ))
            .toList();

        List<CaseDetailResponse.EventItem> events = investigationEventRepository
            .findByInvestigationIdOrderByCreatedAtDesc(id).stream()
            .map(e -> new CaseDetailResponse.EventItem(
                e.getId(),
                e.getEventType(),
                e.getPayload(),
                e.getCreatedAt()
            ))
            .toList();

        return new CaseDetailResponse(
            investigation.getId(),
            investigation.getCaseNumber(),
            investigation.getCaseNumber(),
            investigation.getTitle(),
            investigation.getDescription(),
            investigation.getStatus(),
            investigation.getPriority(),
            investigation.getFindings(),
            investigation.getAssignedTo() != null ? investigation.getAssignedTo().getId() : null,
            investigation.isSynthetic(),
            investigation.getClosedAt(),
            investigation.getCreatedAt(),
            investigation.getUpdatedAt(),
            notes,
            accounts,
            transactions,
            events
        );
    }

    @Transactional
    public CaseResponse create(CaseRequest request) {
        return create(request, null, null, null);
    }

    @Transactional
    public CaseResponse create(
        CaseRequest request,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        User actor = principal != null ? userRepository.findById(principal.getId()).orElse(null) : null;

        Investigation investigation = new Investigation();
        investigation.setCaseNumber(nextCaseNumber());
        investigation.setTitle(request.title());
        investigation.setDescription(request.description());
        investigation.setPriority(normalizePriority(request.priority()));
        investigation.setStatus("OPEN");
        investigation.setSynthetic(false);
        investigation.setCreatedBy(actor);
        investigation.setAssignedTo(actor);
        Investigation saved = investigationRepository.save(investigation);

        recordEvent(saved, actor, "CASE_CREATED", Map.of(
            "caseNumber", saved.getCaseNumber(),
            "status", saved.getStatus(),
            "priority", saved.getPriority()
        ));

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "INVESTIGATOR",
            "CASE_CREATED",
            "investigation",
            saved.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("caseNumber", saved.getCaseNumber(), "title", saved.getTitle())
        ));

        return toResponse(saved);
    }

    @Transactional
    public CaseResponse updateStatus(
        UUID id,
        CaseStatusUpdateRequest request,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        Investigation investigation = investigationRepository.findById(id)
            .orElseThrow(() -> new ApiNotFoundException("Investigation case not found."));

        String nextStatus = request.status().trim().toUpperCase(Locale.ROOT);
        if (!STATUSES.contains(nextStatus)) {
            throw new ApiBadRequestException("Unsupported case status: " + request.status());
        }

        String currentStatus = investigation.getStatus();
        if (!currentStatus.equals(nextStatus)) {
            Set<String> allowed = ALLOWED_TRANSITIONS.getOrDefault(currentStatus, Set.of());
            if (!allowed.contains(nextStatus)) {
                throw new ApiConflictException(
                    "Invalid case status transition from " + currentStatus + " to " + nextStatus
                );
            }
            investigation.setStatus(nextStatus);
            if ("CLOSED".equals(nextStatus)) {
                investigation.setClosedAt(Instant.now());
            }
        }

        if (request.findings() != null && !request.findings().isBlank()) {
            investigation.setFindings(request.findings().trim());
        }

        Investigation saved = investigationRepository.save(investigation);
        User actor = principal != null ? userRepository.findById(principal.getId()).orElse(null) : null;

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("fromStatus", currentStatus);
        payload.put("toStatus", nextStatus);
        if (request.reason() != null && !request.reason().isBlank()) {
            payload.put("reason", request.reason().trim());
        }
        recordEvent(saved, actor, "STATUS_CHANGED", payload);

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "INVESTIGATOR",
            "CASE_STATUS_UPDATED",
            "investigation",
            saved.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            payload
        ));

        return toResponse(saved);
    }

    @Transactional
    public CaseDetailResponse.NoteItem addNote(
        UUID id,
        CaseNoteRequest request,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        Investigation investigation = investigationRepository.findById(id)
            .orElseThrow(() -> new ApiNotFoundException("Investigation case not found."));

        String content = request.resolvedContent();
        if (content.isBlank()) {
            throw new ApiBadRequestException("Note content is required.");
        }

        User actor = principal != null ? userRepository.findById(principal.getId()).orElse(null) : null;
        InvestigationNote note = new InvestigationNote();
        note.setInvestigation(investigation);
        note.setAuthor(actor);
        note.setContent(content);
        note.setNoteType(normalizeNoteType(request.noteType()));
        InvestigationNote saved = investigationNoteRepository.save(note);

        recordEvent(investigation, actor, "NOTE_ADDED", Map.of(
            "noteId", saved.getId().toString(),
            "noteType", saved.getNoteType()
        ));

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "INVESTIGATOR",
            "CASE_NOTE_ADDED",
            "investigation",
            investigation.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            Map.of("noteId", saved.getId().toString())
        ));

        return new CaseDetailResponse.NoteItem(
            saved.getId(),
            saved.getContent(),
            saved.getNoteType(),
            actor != null ? actor.getUsername() : "system",
            saved.getCreatedAt()
        );
    }

    @Transactional
    public CaseDetailResponse attachEvidence(
        UUID id,
        CaseEvidenceRequest request,
        UserPrincipal principal,
        String ipAddress,
        String userAgent
    ) {
        Investigation investigation = investigationRepository.findById(id)
            .orElseThrow(() -> new ApiNotFoundException("Investigation case not found."));
        User actor = principal != null ? userRepository.findById(principal.getId()).orElse(null) : null;

        int accountsAdded = 0;
        int txAdded = 0;

        if (request.accountIds() != null) {
            for (UUID accountId : request.accountIds()) {
                Account account = accountRepository.findById(accountId).orElse(null);
                if (account != null && !investigationAccountRepository.existsByInvestigationIdAndAccountId(id, account.getId())) {
                    InvestigationAccount ia = new InvestigationAccount();
                    ia.setInvestigation(investigation);
                    ia.setAccount(account);
                    ia.setAddedBy(actor);
                    ia.setNotes(request.notes());
                    investigationAccountRepository.save(ia);
                    accountsAdded++;
                }
            }
        }

        if (request.accountNumbers() != null) {
            for (String acctNum : request.accountNumbers()) {
                if (acctNum == null || acctNum.isBlank()) continue;
                Account account = accountRepository.findByAccountNumber(acctNum.trim()).orElse(null);
                if (account != null && !investigationAccountRepository.existsByInvestigationIdAndAccountId(id, account.getId())) {
                    InvestigationAccount ia = new InvestigationAccount();
                    ia.setInvestigation(investigation);
                    ia.setAccount(account);
                    ia.setAddedBy(actor);
                    ia.setNotes(request.notes());
                    investigationAccountRepository.save(ia);
                    accountsAdded++;
                }
            }
        }

        if (request.transactionIds() != null) {
            for (UUID txId : request.transactionIds()) {
                Transaction tx = transactionRepository.findById(txId).orElse(null);
                if (tx != null && !investigationTransactionRepository.existsByInvestigationIdAndTransactionId(id, tx.getId())) {
                    InvestigationTransaction it = new InvestigationTransaction();
                    it.setInvestigation(investigation);
                    it.setTransaction(tx);
                    it.setAddedBy(actor);
                    it.setEvidenceTag("CASE_EVIDENCE");
                    it.setNotes(request.notes());
                    investigationTransactionRepository.save(it);
                    txAdded++;
                }
            }
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("accountsAdded", accountsAdded);
        payload.put("transactionsAdded", txAdded);
        if (request.graphSnapshot() != null) {
            payload.put("graphSnapshot", request.graphSnapshot());
        }
        recordEvent(investigation, actor, "EVIDENCE_ATTACHED", payload);

        auditLogService.record(new AuditLogService.AuditCommand(
            principal != null ? principal.getId() : null,
            principal != null ? principal.getUsername() : "system",
            principal != null ? principal.getRole().name() : "INVESTIGATOR",
            "CASE_EVIDENCE_ATTACHED",
            "investigation",
            investigation.getId().toString(),
            "SUCCESS",
            ipAddress,
            userAgent,
            payload
        ));

        return getDetail(id);
    }

    private void recordEvent(
        Investigation investigation,
        User actor,
        String eventType,
        Map<String, Object> payload
    ) {
        InvestigationEvent event = new InvestigationEvent();
        event.setInvestigation(investigation);
        event.setActor(actor);
        event.setEventType(eventType);
        event.setPayload(payload != null ? payload : Map.of());
        investigationEventRepository.save(event);
    }

    private CaseResponse toResponse(Investigation investigation) {
        return new CaseResponse(
            investigation.getId(),
            investigation.getCaseNumber(),
            investigation.getCaseNumber(),
            investigation.getTitle(),
            investigation.getDescription(),
            investigation.getStatus(),
            investigation.getPriority(),
            investigation.isSynthetic(),
            investigation.getCreatedAt()
        );
    }

    private String nextCaseNumber() {
        String token = UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase(Locale.ROOT);
        return "CASE-" + token;
    }

    private String normalizePriority(String priority) {
        if (priority == null || priority.isBlank()) {
            return "MEDIUM";
        }
        String normalized = priority.trim().toUpperCase(Locale.ROOT);
        return PRIORITIES.contains(normalized) ? normalized : "MEDIUM";
    }

    private String normalizeNoteType(String noteType) {
        if (noteType == null || noteType.isBlank()) {
            return "ANALYST_NOTE";
        }
        String upper = noteType.trim().toUpperCase(Locale.ROOT);
        return Set.of("ANALYST_NOTE", "FINDING", "AI_SUGGESTION", "EVIDENCE_SUMMARY", "STATUS_RATIONALE")
            .contains(upper) ? upper : "ANALYST_NOTE";
    }
}
