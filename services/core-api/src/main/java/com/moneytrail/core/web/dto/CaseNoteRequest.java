package com.moneytrail.core.web.dto;

public record CaseNoteRequest(
    String content,
    String note,
    String noteType
) {
    public String resolvedContent() {
        if (content != null && !content.isBlank()) return content.trim();
        if (note != null && !note.isBlank()) return note.trim();
        return "";
    }
}
