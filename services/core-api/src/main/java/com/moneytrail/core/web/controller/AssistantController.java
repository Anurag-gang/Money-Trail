package com.moneytrail.core.web.controller;

import com.moneytrail.core.security.UserPrincipal;
import com.moneytrail.core.service.AssistantService;
import com.moneytrail.core.web.dto.AssistantRequest;
import com.moneytrail.core.web.dto.AssistantResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/assistant")
public class AssistantController {

    private final AssistantService assistantService;

    public AssistantController(AssistantService assistantService) {
        this.assistantService = assistantService;
    }

    @PostMapping("/chat")
    public ResponseEntity<AssistantResponse> chat(
        @Valid @RequestBody AssistantRequest request,
        @AuthenticationPrincipal UserPrincipal principal,
        HttpServletRequest httpRequest
    ) {
        return ResponseEntity.ok(assistantService.chat(
            request, principal, httpRequest.getRemoteAddr(), httpRequest.getHeader("User-Agent")
        ));
    }
}
