package vn.aeoc.business.recommend.service;

import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.recommend.LutSimilarity;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class SimilarityServiceTest {

    private final SimilarityService similarityService = new SimilarityService();
    private static final Offset<Double> EPS = Offset.offset(0.0001);

    @Test
    @DisplayName("TC-08 sim tổng")
    void TC08_totalSim() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        Map<String, Double> bAB = similarityService.blockSims(ix, 1, 2);
        assertThat(bAB.get("tag")).isCloseTo(0.5363, EPS);
        assertThat(bAB.get("category")).isCloseTo(0.6053, EPS);
        assertThat(bAB.get("style")).isEqualTo(1.0);
        assertThat(bAB.get("text")).isCloseTo(0.5924, EPS);
        assertThat(bAB.get("creator")).isEqualTo(0.0);
        assertThat(bAB.get("color")).isCloseTo(0.8238, EPS);

        assertThat(similarityService.sim(ix, 1, 2)).isCloseTo(0.6669, EPS);
        assertThat(similarityService.sim(ix, 1, 3)).isCloseTo(0.0833, EPS);
        assertThat(similarityService.sim(ix, 2, 3)).isCloseTo(0.0397, EPS);
        assertThat(similarityService.sim(ix, 1, 1)).isCloseTo(1.0, EPS);
    }

    @Test
    @DisplayName("TC-09 UT-06: tính chất của sim")
    void TC09_simProperties() {
        RecommendProperties props = RecommendFixtures.defaultProperties();

        // 1. Kho §9.1
        List<Lut> luts3 = RecommendFixtures.create3Luts();
        LutVectorIndex ix3 = LutVectorIndex.build(luts3, props);
        for (int i : ix3.ids()) {
            assertThat(similarityService.sim(ix3, i, i)).isCloseTo(1.0, Offset.offset(1e-9));
            for (int j : ix3.ids()) {
                double sIJ = similarityService.sim(ix3, i, j);
                double sJI = similarityService.sim(ix3, j, i);
                assertThat(sIJ).isCloseTo(sJI, Offset.offset(1e-9));
                assertThat(sIJ).isBetween(0.0, 1.0);
            }
        }

        // 2. Kho 30 LUT sinh ngẫu nhiên (hạt giống 7, LUT nào cũng đủ 6 khối)
        Random rnd = new Random(7);
        List<Lut> luts30 = new ArrayList<>(30);
        List<String> styles = List.of("am-ap", "lanh", "co-dien", "hien-dai");
        for (int i = 1; i <= 30; i++) {
            Lut l = new Lut();
            l.setId(i);
            l.setTitle("LUT ngẫu nhiên " + i + " phong cách đẹp");
            l.setDescription("Mô tả chi tiết cho LUT " + i + " với màu sắc ấn tượng");
            l.setCreatorId(1 + rnd.nextInt(5));
            l.setStyle(styles.get(rnd.nextInt(styles.size())));
            l.setTags(List.of("tag" + rnd.nextInt(10), "tag" + rnd.nextInt(10) + 10));
            l.setCategories(List.of("cat" + rnd.nextInt(5)));
            l.setDownloadCount(rnd.nextInt(100));
            l.setColorFeature(RecommendFixtures.createColor(
                    rnd.nextDouble(), rnd.nextDouble(), rnd.nextDouble(),
                    rnd.nextDouble() * 10 - 5, rnd.nextDouble(), rnd.nextDouble(),
                    rnd.nextDouble(), rnd.nextDouble(), rnd.nextDouble(), 0
            ));
            luts30.add(l);
        }

        LutVectorIndex ix30 = LutVectorIndex.build(luts30, props);
        for (int i : ix30.ids()) {
            assertThat(similarityService.sim(ix30, i, i)).isCloseTo(1.0, Offset.offset(1e-9));
            for (int j : ix30.ids()) {
                double sIJ = similarityService.sim(ix30, i, j);
                double sJI = similarityService.sim(ix30, j, i);
                assertThat(sIJ).isCloseTo(sJI, Offset.offset(1e-9));
                assertThat(sIJ).isBetween(0.0, 1.0);
            }
        }
    }

    @Test
    @DisplayName("TC-11 Top-K và thứ tự hoà điểm")
    void TC11_topKAndTieBreakers() {
        RecommendProperties props = RecommendFixtures.defaultProperties();
        List<Lut> luts3 = RecommendFixtures.create3Luts();

        // 1. similarity-top = 1 trên 3 LUT -> 3 dòng: (A->B 0.6669), (B->A 0.6669), (C->A 0.0833)
        props.setSimilarityTop(1);
        LutVectorIndex ixTop1 = LutVectorIndex.build(luts3, props);
        List<LutSimilarity> rows1 = similarityService.topSimilar(ixTop1);
        assertThat(rows1).hasSize(3);
        assertThat(rows1.get(0).getLutId()).isEqualTo(1);
        assertThat(rows1.get(0).getSimilarLutId()).isEqualTo(2);
        assertThat(rows1.get(0).getScore()).isCloseTo(0.6669, EPS);

        assertThat(rows1.get(1).getLutId()).isEqualTo(2);
        assertThat(rows1.get(1).getSimilarLutId()).isEqualTo(1);
        assertThat(rows1.get(1).getScore()).isCloseTo(0.6669, EPS);

        assertThat(rows1.get(2).getLutId()).isEqualTo(3);
        assertThat(rows1.get(2).getSimilarLutId()).isEqualTo(1);
        assertThat(rows1.get(2).getScore()).isCloseTo(0.0833, EPS);

        // 2. similarity-top = 50 trên 3 LUT -> 6 dòng, không có (i, i)
        props.setSimilarityTop(50);
        LutVectorIndex ixTop50 = LutVectorIndex.build(luts3, props);
        List<LutSimilarity> rows50 = similarityService.topSimilar(ixTop50);
        assertThat(rows50).hasSize(6);
        for (LutSimilarity s : rows50) {
            assertThat(s.getLutId()).isNotEqualTo(s.getSimilarLutId());
        }

        // 3. Kho phụ 4 LUT: A và ba LUT X, Y, Z giống hệt nhau về nội dung
        // downloadCount X = 5, Y = 10, Z = 10, id X < Y < Z
        Lut a = RecommendFixtures.lutA();
        a.setId(1);

        Lut x = RecommendFixtures.lutB();
        x.setId(10);
        x.setDownloadCount(5);

        Lut y = RecommendFixtures.lutB();
        y.setId(20);
        y.setDownloadCount(10);

        Lut z = RecommendFixtures.lutB();
        z.setId(30);
        z.setDownloadCount(10);

        LutVectorIndex ixTie = LutVectorIndex.build(List.of(a, x, y, z), props);
        List<LutSimilarity> rowsTie = similarityService.topSimilar(ixTie);

        // Lấy danh sách của A (lutId = 1)
        List<Integer> similarToA = rowsTie.stream()
                .filter(r -> r.getLutId() == 1)
                .map(LutSimilarity::getSimilarLutId)
                .toList();

        // Thứ tự mong đợi: Y (id 20, dl 10), Z (id 30, dl 10), X (id 10, dl 5)
        assertThat(similarToA).containsExactly(20, 30, 10);
    }

    @Test
    @DisplayName("TC-12 Hiệu năng")
    void TC12_performance() {
        RecommendProperties props = RecommendFixtures.defaultProperties();
        props.setSimilarityTop(50);

        Random rnd = new Random(42);
        List<String> vocabulary = new ArrayList<>(200);
        for (int i = 0; i < 200; i++) vocabulary.add("word" + i);

        List<String> tags = new ArrayList<>(40);
        for (int i = 0; i < 40; i++) tags.add("tag" + i);

        List<String> styles = new ArrayList<>(8);
        for (int i = 0; i < 8; i++) styles.add("style" + i);

        List<String> categories = new ArrayList<>(12);
        for (int i = 0; i < 12; i++) categories.add("cat" + i);

        List<Lut> luts = new ArrayList<>(1000);
        for (int i = 1; i <= 1000; i++) {
            Lut l = new Lut();
            l.setId(i);
            l.setTitle(vocabulary.get(rnd.nextInt(200)) + " " + vocabulary.get(rnd.nextInt(200)) + " " + vocabulary.get(rnd.nextInt(200)));
            l.setDescription(vocabulary.get(rnd.nextInt(200)) + " " + vocabulary.get(rnd.nextInt(200)) + " " + vocabulary.get(rnd.nextInt(200)));
            l.setCreatorId(1 + rnd.nextInt(20));
            l.setStyle(styles.get(rnd.nextInt(8)));
            l.setTags(List.of(tags.get(rnd.nextInt(40)), tags.get(rnd.nextInt(40))));
            l.setCategories(List.of(categories.get(rnd.nextInt(12))));
            l.setDownloadCount(rnd.nextInt(5000));
            l.setColorFeature(RecommendFixtures.createColor(
                    rnd.nextDouble(), rnd.nextDouble(), rnd.nextDouble(),
                    rnd.nextDouble() * 20 - 10, rnd.nextDouble(), rnd.nextDouble(),
                    rnd.nextDouble(), rnd.nextDouble(), rnd.nextDouble(), 0
            ));
            luts.add(l);
        }

        long start = System.currentTimeMillis();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);
        List<LutSimilarity> result = similarityService.topSimilar(ix);
        long elapsed = System.currentTimeMillis() - start;

        assertThat(elapsed).isLessThan(3000L);
        assertThat(result).hasSize(50000); // 1000 LUTs * 50
    }
}
