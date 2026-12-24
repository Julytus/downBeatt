package vn.aeoc.business.lut.service;

import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

class LutSlugGeneratorTest {

    @Test
    void TC01_toSlugAndNextFree() {
        assertThat(LutSlugGenerator.toSlug("Đà Lạt Mộng Mơ")).isEqualTo("da-lat-mong-mo");
        assertThat(LutSlugGenerator.toSlug("  Neo -- Tokyo!! ")).isEqualTo("neo-tokyo");
        assertThat(LutSlugGenerator.toSlug("!!!")).isEqualTo("lut");
        assertThat(LutSlugGenerator.toSlug("Ánh Trăng 2026")).isEqualTo("anh-trang-2026");

        Set<String> exists = Set.of("da-lat", "da-lat-2");
        assertThat(LutSlugGenerator.nextFree("da-lat", exists::contains)).isEqualTo("da-lat-3");
    }
}
