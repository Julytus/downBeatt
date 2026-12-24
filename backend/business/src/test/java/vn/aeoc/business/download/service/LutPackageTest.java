package vn.aeoc.business.download.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;

class LutPackageTest {

    @Test
    @DisplayName("TC-01: Tên gốc từ tiêu đề theo plan §5.2 và giới hạn 60 ký tự")
    void tc01_baseNameAndFileName() {
        // 5 dòng bảng §5.2
        assertThat(LutPackage.baseName("Xanh Điện Ảnh", 1)).isEqualTo("Xanh-Dien-Anh");
        assertThat(LutPackage.fileName("Xanh-Dien-Anh")).isEqualTo("Xanh-Dien-Anh-LUT-DownBeat.zip");

        assertThat(LutPackage.baseName("Đà Lạt Sương", 2)).isEqualTo("Da-Lat-Suong");
        assertThat(LutPackage.fileName("Da-Lat-Suong")).isEqualTo("Da-Lat-Suong-LUT-DownBeat.zip");

        assertThat(LutPackage.baseName("Kodak 400", 3)).isEqualTo("Kodak-400");
        assertThat(LutPackage.fileName("Kodak-400")).isEqualTo("Kodak-400-LUT-DownBeat.zip");

        assertThat(LutPackage.baseName("Retro 1970", 4)).isEqualTo("Retro-1970");
        assertThat(LutPackage.fileName("Retro-1970")).isEqualTo("Retro-1970-LUT-DownBeat.zip");

        assertThat(LutPackage.baseName("  !!! ", 37)).isEqualTo("LUT-37");
        assertThat(LutPackage.fileName("LUT-37")).isEqualTo("LUT-37-LUT-DownBeat.zip");

        // Tiêu đề 80 ký tự "Phim Nhựa " lặp lại
        String longTitle = "Phim Nhựa ".repeat(8);
        String base = LutPackage.baseName(longTitle, 99);
        assertThat(base.length()).isLessThanOrEqualTo(60);
        assertThat(base).doesNotEndWith("-");
    }

    @Test
    @DisplayName("TC-02: Khoá zip trong bucket riêng tư")
    void tc02_zipKey() {
        assertThat(LutPackage.zipKey("lut/xanh-dien-anh.cube", "Xanh-Dien-Anh-LUT-DownBeat.zip"))
                .isEqualTo("zip/lut/xanh-dien-anh/Xanh-Dien-Anh-LUT-DownBeat.zip");

        assertThat(LutPackage.zipKey("lut/37/9b2f.cube", "A-LUT-DownBeat.zip"))
                .isEqualTo("zip/lut/37/9b2f/A-LUT-DownBeat.zip");
    }

    @Test
    @DisplayName("TC-03: Nội dung zip đúng 1 entry, method DEFLATED, byte giữ nguyên")
    void tc03_zipContent() throws IOException {
        byte[] cube = "TITLE \"Test\"\nLUT_3D_SIZE 2\n0 0 0\n".getBytes(StandardCharsets.UTF_8);
        byte[] zipBytes = LutPackage.zip("Kodak-400", cube);

        List<ZipEntry> entries = new ArrayList<>();
        byte[] readCube = null;

        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                entries.add(entry);
                readCube = zis.readAllBytes();
                zis.closeEntry();
            }
        }

        assertThat(entries).hasSize(1);
        ZipEntry singleEntry = entries.get(0);
        assertThat(singleEntry.getName()).isEqualTo("Kodak-400-LUT/Assets/Kodak-400.cube");
        assertThat(singleEntry.getMethod()).isEqualTo(ZipEntry.DEFLATED);
        assertThat(readCube).isEqualTo(cube);
    }
}
