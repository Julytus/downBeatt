package vn.aeoc.business.recommend.index;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class TagNormalizerTest {

    @Test
    @DisplayName("TC-01 Chuẩn hoá thẻ và đồng nghĩa")
    void TC01_normalizeTagsAndSynonyms() {
        assertThat(TagNormalizer.normalize("  Hoàng   Hôn ")).isEqualTo("hoàng hôn");
        assertThat(TagNormalizer.normalize("B&W")).isEqualTo("đen trắng");
        assertThat(TagNormalizer.normalize("Black and White")).isEqualTo("đen trắng");
        assertThat(TagNormalizer.normalize("Trắng Đen")).isEqualTo("đen trắng");
        assertThat(TagNormalizer.normalize("Cổ Điển")).isEqualTo("vintage");
        assertThat(TagNormalizer.normalize("Film")).isEqualTo("phim");
        assertThat(TagNormalizer.normalize("hoa\u0300ng ho\u0302n")).isEqualTo("hoàng hôn"); // NFD

        // LUT có thẻ ["b&w", "Đen trắng"] chỉ có 1 chiều "đen trắng" trong vector thẻ
        Lut lut = new Lut();
        lut.setId(1);
        lut.setTags(List.of("b&w", "Đen trắng"));

        LutVectorIndex ix = LutVectorIndex.build(List.of(lut), new RecommendProperties());
        assertThat(ix.tagVector(1)).containsOnlyKeys("đen trắng");
    }
}
