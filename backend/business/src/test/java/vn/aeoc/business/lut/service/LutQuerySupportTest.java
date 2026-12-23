package vn.aeoc.business.lut.service;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.assertj.core.api.Assertions.assertThat;

class LutQuerySupportTest {
    @Test void TC40_normalizesTerms() {
        assertThat(LutQuerySupport.normalizeTerms(" analog ", List.of("", "  phim", "phim", "a\u0302\u0301m")))
                .containsExactly("analog", "phim", "ấm");
        assertThat(LutQuerySupport.normalizeTerms(null, java.util.stream.IntStream.range(0,12).mapToObj(i->"x"+i).toList())).hasSize(10);
        assertThat(LutQuerySupport.normalizeTerms(null, List.of("x".repeat(150))).get(0)).hasSize(100);
    }
    @Test void TC41_escapesLikeWildcards() {
        assertThat(LutQuerySupport.toLikePattern("100%_a\\b")).isEqualTo("%100\\%\\_a\\\\b%");
    }
    @Test void TC42_boundsPagingAndParsesSort() {
        assertThat(List.of(LutQuerySupport.limit(null), LutQuerySupport.limit(0), LutQuerySupport.limit(100), LutQuerySupport.limit(20)))
                .containsExactly(12,12,48,20);
        assertThat(List.of(LutQuerySupport.page(0), LutQuerySupport.page(-1), LutQuerySupport.page(3))).containsExactly(1,1,3);
        assertThat(vn.aeoc.business.lut.constant.LutSort.parse(null)).isEqualTo(vn.aeoc.business.lut.constant.LutSort.RELEVANCE);
        assertThat(vn.aeoc.business.lut.constant.LutSort.parse("abc")).isEqualTo(vn.aeoc.business.lut.constant.LutSort.RELEVANCE);
        assertThat(vn.aeoc.business.lut.constant.LutSort.parse("newest")).isEqualTo(vn.aeoc.business.lut.constant.LutSort.NEWEST);
    }
}
