package vn.aeoc.business.lut.seed;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import vn.aeoc.business.lut.feature.ColorFeatureExtractor;
import vn.aeoc.business.lut.feature.CubeLut;
import vn.aeoc.business.lut.feature.CubeParser;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.offset;

class CubeFilterTest {

    @Test
    @DisplayName("TC-01: .cube đồng nhất đúng định dạng")
    void tc01_identityCubeFormat() {
        byte[] bytes = CubeFilter.writeCube("DownBeat identity LUT", "");
        String content = new String(bytes, StandardCharsets.UTF_8);
        assertThat(content).endsWith("\n");

        String[] lines = content.split("\n");
        assertThat(lines).hasSize(35939);
        assertThat(lines[0]).isEqualTo("TITLE \"DownBeat identity LUT\"");
        assertThat(lines[1]).isEqualTo("LUT_3D_SIZE 33");

        for (int i = 0; i < 35937; i++) {
            String line = lines[i + 2];
            String[] parts = line.split("\\s+");
            assertThat(parts).hasSize(3);

            double actualR = Double.parseDouble(parts[0]);
            double actualG = Double.parseDouble(parts[1]);
            double actualB = Double.parseDouble(parts[2]);

            int b = i / 1089;
            int g = (i / 33) % 33;
            int r = i % 33;

            double expectedR = r / 32.0;
            double expectedG = g / 32.0;
            double expectedB = b / 32.0;

            assertThat(actualR).isCloseTo(expectedR, offset(1e-6));
            assertThat(actualG).isCloseTo(expectedG, offset(1e-6));
            assertThat(actualB).isCloseTo(expectedB, offset(1e-6));
        }
    }

    @Test
    @DisplayName("TC-02: Phân tích chuỗi filter")
    void tc02_parseFilter() {
        List<CubeFilter.Op> ops1 = CubeFilter.parse("saturate(1.5) hue-rotate(-12deg) contrast(1.15)");
        assertThat(ops1).hasSize(3);
        assertThat(ops1.get(0).name()).isEqualTo("saturate");
        assertThat(ops1.get(0).value()).isCloseTo(1.5, offset(1e-9));
        assertThat(ops1.get(1).name()).isEqualTo("hue-rotate");
        assertThat(ops1.get(1).value()).isCloseTo(-12.0, offset(1e-9));
        assertThat(ops1.get(2).name()).isEqualTo("contrast");
        assertThat(ops1.get(2).value()).isCloseTo(1.15, offset(1e-9));

        List<CubeFilter.Op> ops2 = CubeFilter.parse("hue-rotate(0.5turn)");
        assertThat(ops2).hasSize(1);
        assertThat(ops2.get(0).name()).isEqualTo("hue-rotate");
        assertThat(ops2.get(0).value()).isCloseTo(180.0, offset(1e-9));

        List<CubeFilter.Op> ops3 = CubeFilter.parse(null);
        assertThat(ops3).isEmpty();
    }

    @Test
    @DisplayName("TC-03: Từng phép biến đổi, tính tay")
    void tc03_applySingleOp() {
        double[] r1 = CubeFilter.apply(1, 0, 0, List.of(new CubeFilter.Op("grayscale", 1)));
        assertThat(r1[0]).isCloseTo(0.2126, offset(1e-9));
        assertThat(r1[1]).isCloseTo(0.2126, offset(1e-9));
        assertThat(r1[2]).isCloseTo(0.2126, offset(1e-9));

        double[] r2 = CubeFilter.apply(0.8, 0.4, 0.2, List.of(new CubeFilter.Op("brightness", 0.5)));
        assertThat(r2[0]).isCloseTo(0.4, offset(1e-9));
        assertThat(r2[1]).isCloseTo(0.2, offset(1e-9));
        assertThat(r2[2]).isCloseTo(0.1, offset(1e-9));

        double[] r3 = CubeFilter.apply(0.6, 0.5, 0.1, List.of(new CubeFilter.Op("contrast", 2)));
        assertThat(r3[0]).isCloseTo(0.7, offset(1e-9));
        assertThat(r3[1]).isCloseTo(0.5, offset(1e-9));
        assertThat(r3[2]).isCloseTo(0.0, offset(1e-9));

        double[] r4 = CubeFilter.apply(1, 1, 1, List.of(new CubeFilter.Op("sepia", 1)));
        assertThat(r4[0]).isCloseTo(1.0, offset(1e-9));
        assertThat(r4[1]).isCloseTo(1.0, offset(1e-9));
        assertThat(r4[2]).isCloseTo(0.937, offset(1e-9));

        double[] r5 = CubeFilter.apply(1, 0, 0, List.of(new CubeFilter.Op("saturate", 0)));
        assertThat(r5[0]).isCloseTo(0.213, offset(1e-9));
        assertThat(r5[1]).isCloseTo(0.213, offset(1e-9));
        assertThat(r5[2]).isCloseTo(0.213, offset(1e-9));
    }

    @Test
    @DisplayName("TC-04: Khớp giá trị bản Python")
    void tc04_matchesPythonReferenceValues() throws IOException {
        ClassPathResource res = new ClassPathResource("seed/kho-lut/luts.json");
        ObjectMapper mapper = new ObjectMapper();
        JsonNode root = mapper.readTree(res.getInputStream());
        JsonNode luts = root.get("luts");

        SeedManifest xanhDienAnh = null;
        SeedManifest phoDem = null;
        for (JsonNode node : luts) {
            if ("xanh-dien-anh".equals(node.get("slug").asText())) {
                xanhDienAnh = mapper.treeToValue(node, SeedManifest.class);
            } else if ("pho-dem".equals(node.get("slug").asText())) {
                phoDem = mapper.treeToValue(node, SeedManifest.class);
            }
        }
        assertThat(xanhDienAnh).isNotNull();
        assertThat(phoDem).isNotNull();

        byte[] bytesXanh = CubeFilter.writeCube(xanhDienAnh.getTitle(), xanhDienAnh.getFilter());
        String[] linesXanh = new String(bytesXanh, StandardCharsets.UTF_8).split("\n");
        assertThat(linesXanh[999]).isEqualTo("0.113924 1.000000 0.000000");
        assertThat(linesXanh[9398]).isEqualTo("0.989223 0.599479 0.056178");
        assertThat(linesXanh[17970]).isEqualTo("0.500000 0.500000 0.500000");

        byte[] bytesPho = CubeFilter.writeCube(phoDem.getTitle(), phoDem.getFilter());
        String[] linesPho = new String(bytesPho, StandardCharsets.UTF_8).split("\n");
        assertThat(linesPho[9398]).isEqualTo("0.621099 0.633668 0.000000");
    }

    @Test
    @DisplayName("TC-05: Khớp kích thước bản Python")
    void tc05_matchesPythonFileSize() throws IOException {
        ClassPathResource res = new ClassPathResource("seed/kho-lut/luts.json");
        ObjectMapper mapper = new ObjectMapper();
        JsonNode root = mapper.readTree(res.getInputStream());
        JsonNode luts = root.get("luts");

        SeedManifest xanh = null;
        SeedManifest chuan = null;
        for (JsonNode node : luts) {
            if ("xanh-dien-anh".equals(node.get("slug").asText())) {
                xanh = mapper.treeToValue(node, SeedManifest.class);
            } else if ("chuan-dien-anh".equals(node.get("slug").asText())) {
                chuan = mapper.treeToValue(node, SeedManifest.class);
            }
        }
        assertThat(xanh).isNotNull();
        assertThat(chuan).isNotNull();

        byte[] bytesXanh = CubeFilter.writeCube(xanh.getTitle(), xanh.getFilter());
        assertThat(bytesXanh.length).isEqualTo(970341);

        byte[] bytesChuan = CubeFilter.writeCube(chuan.getTitle(), chuan.getFilter());
        assertThat(bytesChuan.length).isEqualTo(970344);
    }

    @Test
    @DisplayName("TC-06: .cube sinh ra đọc được bằng CubeParser và đo được đặc trưng màu")
    void tc06_readableByCubeParserAndFeatureExtractor() throws IOException {
        ClassPathResource res = new ClassPathResource("seed/kho-lut/luts.json");
        ObjectMapper mapper = new ObjectMapper();
        JsonNode root = mapper.readTree(res.getInputStream());
        JsonNode luts = root.get("luts");

        SeedManifest xanh = null;
        SeedManifest noir = null;
        for (JsonNode node : luts) {
            if ("xanh-dien-anh".equals(node.get("slug").asText())) {
                xanh = mapper.treeToValue(node, SeedManifest.class);
            } else if ("noir".equals(node.get("slug").asText())) {
                noir = mapper.treeToValue(node, SeedManifest.class);
            }
        }
        assertThat(xanh).isNotNull();
        assertThat(noir).isNotNull();

        byte[] bytesXanh = CubeFilter.writeCube(xanh.getTitle(), xanh.getFilter());
        CubeLut lutXanh = CubeParser.parse(new ByteArrayInputStream(bytesXanh));
        assertThat(lutXanh).isNotNull();
        assertThat(lutXanh.size()).isEqualTo(33);
        LutColorFeature featXanh = ColorFeatureExtractor.extract(lutXanh);
        assertThat(featXanh.getIsMono()).isEqualTo(0);

        byte[] bytesNoir = CubeFilter.writeCube(noir.getTitle(), noir.getFilter());
        CubeLut lutNoir = CubeParser.parse(new ByteArrayInputStream(bytesNoir));
        assertThat(lutNoir).isNotNull();
        assertThat(lutNoir.size()).isEqualTo(33);
        LutColorFeature featNoir = ColorFeatureExtractor.extract(lutNoir);
        assertThat(featNoir.getIsMono()).isEqualTo(1);
    }
}
