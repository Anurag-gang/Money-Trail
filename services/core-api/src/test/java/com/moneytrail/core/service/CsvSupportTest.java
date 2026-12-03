package com.moneytrail.core.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;

class CsvSupportTest {

    @Test
    void parsesQuotedFieldsCommasAndEmbeddedNewlines() {
        String csv = "a,b,c\n1,\"two,three\",\"line1\nline2\"\n";

        List<List<String>> rows = CsvSupport.parse(csv);

        assertThat(rows).hasSize(2);
        assertThat(rows.get(1)).containsExactly("1", "two,three", "line1\nline2");
    }

    @Test
    void doublesEscapedQuotes() {
        List<List<String>> rows = CsvSupport.parse("value\n\"say \"\"hi\"\"\"\n");

        assertThat(rows.get(1)).containsExactly("say \"hi\"");
    }

    @Test
    void stripsUtf8Bom() {
        List<List<String>> rows = CsvSupport.parse("\uFEFFheader\nvalue\n");

        assertThat(rows.get(0)).containsExactly("header");
    }

    @Test
    void neutralisesSpreadsheetFormulaInjection() {
        assertThat(CsvSupport.escape("=cmd|' /C calc'!A0")).startsWith("'=cmd");
        assertThat(CsvSupport.escape("+1+1")).isEqualTo("'+1+1");
        assertThat(CsvSupport.escape("-1")).isEqualTo("'-1");
        assertThat(CsvSupport.escape("@SUM(A1)")).isEqualTo("'@SUM(A1)");
        assertThat(CsvSupport.escape("\t=1")).isEqualTo("'\t=1");
        assertThat(CsvSupport.escape("\r=1")).isEqualTo("\"'\r=1\"");
    }

    @Test
    void quotesCellsContainingDelimitersOrQuotes() {
        assertThat(CsvSupport.writeRow(List.of("plain", "a,b", "say \"hi\"")))
            .isEqualTo("plain,\"a,b\",\"say \"\"hi\"\"\"");
    }

    @Test
    void rendersNullAsEmptyCell() {
        assertThat(CsvSupport.writeRow(java.util.Arrays.asList(null, "x"))).isEqualTo(",x");
    }
}
