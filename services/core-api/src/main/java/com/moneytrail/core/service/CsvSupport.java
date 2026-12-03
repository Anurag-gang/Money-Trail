package com.moneytrail.core.service;

import java.util.ArrayList;
import java.util.List;

/**
 * Minimal RFC 4180 CSV reader/writer.
 *
 * <p>The writer always neutralises spreadsheet formula injection: a cell whose first
 * character is one of {@code = + - @}, tab or carriage return is prefixed with a single
 * quote so Excel, LibreOffice and Google Sheets treat it as text instead of executing it.
 * Cells containing a delimiter, quote or newline are then quoted and inner quotes doubled.
 */
public final class CsvSupport {

    private static final char[] INJECTION_PREFIXES = {'=', '+', '-', '@', '\t', '\r'};

    private CsvSupport() {
    }

    public static List<List<String>> parse(String content) {
        List<List<String>> rows = new ArrayList<>();
        if (content == null || content.isEmpty()) {
            return rows;
        }
        if (content.charAt(0) == '\uFEFF') {
            content = content.substring(1);
        }

        List<String> row = new ArrayList<>();
        StringBuilder field = new StringBuilder();
        boolean inQuotes = false;

        for (int i = 0; i < content.length(); i++) {
            char c = content.charAt(i);
            if (inQuotes) {
                if (c == '"') {
                    if (i + 1 < content.length() && content.charAt(i + 1) == '"') {
                        field.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    field.append(c);
                }
                continue;
            }

            if (c == '"') {
                inQuotes = true;
            } else if (c == ',') {
                row.add(field.toString());
                field.setLength(0);
            } else if (c == '\n') {
                row.add(field.toString());
                field.setLength(0);
                rows.add(row);
                row = new ArrayList<>();
            } else if (c != '\r') {
                field.append(c);
            }
        }

        if (field.length() > 0 || !row.isEmpty()) {
            row.add(field.toString());
            rows.add(row);
        }

        rows.removeIf(candidate -> candidate.size() == 1 && candidate.get(0).isBlank());
        return rows;
    }

    public static String writeRow(List<String> cells) {
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < cells.size(); i++) {
            if (i > 0) {
                out.append(',');
            }
            out.append(escape(cells.get(i)));
        }
        return out.toString();
    }

    public static String escape(String value) {
        if (value == null) {
            return "";
        }
        String safe = value;
        String trimmed = safe.stripLeading();
        if (!safe.isEmpty() && (isInjectionPrefix(safe.charAt(0))
            || (!trimmed.isEmpty() && isInjectionPrefix(trimmed.charAt(0))))) {
            safe = "'" + safe;
        }
        boolean needsQuotes = safe.indexOf(',') >= 0
            || safe.indexOf('"') >= 0
            || safe.indexOf('\n') >= 0
            || safe.indexOf('\r') >= 0;
        if (needsQuotes) {
            safe = "\"" + safe.replace("\"", "\"\"") + "\"";
        }
        return safe;
    }

    private static boolean isInjectionPrefix(char first) {
        for (char candidate : INJECTION_PREFIXES) {
            if (first == candidate) {
                return true;
            }
        }
        return false;
    }
}
