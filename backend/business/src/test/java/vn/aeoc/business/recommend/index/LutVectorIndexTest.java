package vn.aeoc.business.recommend.index;

import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.service.SimilarityService;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class LutVectorIndexTest {

    private final SimilarityService similarityService = new SimilarityService();
    private static final Offset<Double> EPS = Offset.offset(0.0001);

    @Test
    @DisplayName("TC-03 Khối thẻ TF-IDF")
    void TC03_tagTfIdf() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        assertThat(ix.tagIdf("grain")).isCloseTo(1.6931, EPS);
        assertThat(ix.tagIdf("biển")).isCloseTo(1.6931, EPS);
        assertThat(ix.tagIdf("lạnh")).isCloseTo(1.6931, EPS);
        assertThat(ix.tagIdf("xanh")).isCloseTo(1.6931, EPS);
        assertThat(ix.tagIdf("đêm")).isCloseTo(1.6931, EPS);
        assertThat(ix.tagIdf("ấm")).isCloseTo(1.2877, EPS);
        assertThat(ix.tagIdf("hoàng hôn")).isCloseTo(1.2877, EPS);

        Map<String, Double> vecA = ix.tagVector(1);
        assertThat(vecA.get("grain")).isCloseTo(0.6809, EPS);
        assertThat(vecA.get("ấm")).isCloseTo(0.5179, EPS);
        assertThat(vecA.get("hoàng hôn")).isCloseTo(0.5179, EPS);

        Map<String, Double> simsAB = similarityService.blockSims(ix, 1, 2);
        assertThat(simsAB.get("tag")).isCloseTo(0.5363, EPS);

        Map<String, Double> simsAC = similarityService.blockSims(ix, 1, 3);
        assertThat(simsAC.get("tag")).isCloseTo(0.0, EPS);
    }

    @Test
    @DisplayName("TC-04 Khối danh mục bỏ nhóm phần mềm")
    void TC04_categoryBlockFiltersSoftware() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        assertThat(ix.categoryIdf("am-ap")).isCloseTo(1.2877, EPS);
        assertThat(ix.categoryIdf("du-lich")).isCloseTo(1.6931, EPS);
        assertThat(ix.categoryIdf("lanh")).isCloseTo(1.6931, EPS);
        assertThat(ix.categoryIdf("ban-dem")).isCloseTo(1.6931, EPS);

        Map<String, Double> vecA = ix.categoryVector(1);
        assertThat(vecA).doesNotContainKey("premiere-pro").doesNotContainKey("capcut");
        assertThat(vecA.get("du-lich")).isCloseTo(0.7960, EPS);
        assertThat(vecA.get("am-ap")).isCloseTo(0.6053, EPS);

        Map<String, Double> vecB = ix.categoryVector(2);
        assertThat(vecB).doesNotContainKey("premiere-pro");
        assertThat(vecB.get("am-ap")).isCloseTo(1.0, EPS);

        Map<String, Double> vecC = ix.categoryVector(3);
        assertThat(vecC).doesNotContainKey("capcut");
        assertThat(vecC.get("lanh")).isCloseTo(0.7071, EPS);
        assertThat(vecC.get("ban-dem")).isCloseTo(0.7071, EPS);

        Map<String, Double> simsAB = similarityService.blockSims(ix, 1, 2);
        assertThat(simsAB.get("category")).isCloseTo(0.6053, EPS);

        // Kho phụ 2 LUT chỉ chung premiere-pro
        Lut sub1 = new Lut(); sub1.setId(10); sub1.setCategories(List.of("premiere-pro"));
        Lut sub2 = new Lut(); sub2.setId(20); sub2.setCategories(List.of("premiere-pro"));
        LutVectorIndex subIx = LutVectorIndex.build(List.of(sub1, sub2), props);

        assertThat(subIx.categoryVector(10)).isEmpty();
        assertThat(subIx.categoryVector(20)).isEmpty();
        assertThat(similarityService.blockSims(subIx, 10, 20).get("category")).isEqualTo(0.0);
    }

    @Test
    @DisplayName("TC-05 Khối văn bản")
    void TC05_textBlock() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        assertThat(ix.textIdf("hoàng")).isCloseTo(1.2877, EPS);
        assertThat(ix.textIdf("hôn")).isCloseTo(1.2877, EPS);
        assertThat(ix.textIdf("hoàng hôn")).isCloseTo(1.2877, EPS);
        assertThat(ix.textIdf("ấm")).isCloseTo(1.6931, EPS);
        assertThat(ix.textIdf("tông")).isCloseTo(1.6931, EPS);
        assertThat(ix.textIdf("cam")).isCloseTo(1.6931, EPS);

        Map<String, Double> vecA = ix.textVector(1);
        assertThat(vecA).containsKey("hoàng hôn").doesNotContainKey("hôn ấm").doesNotContainKey("tông cam");

        // Kiểm tra trọng số chuẩn L2 của A
        double normA = Math.sqrt(3 * Math.pow(2.1802, 2) + 3 * Math.pow(1.6931, 2));
        assertThat(vecA.get("hoàng hôn")).isCloseTo(2.1802 / normA, EPS);

        Map<String, Double> simsAB = similarityService.blockSims(ix, 1, 2);
        assertThat(simsAB.get("text")).isCloseTo(0.5924, EPS);

        Map<String, Double> simsAC = similarityService.blockSims(ix, 1, 3);
        assertThat(simsAC.get("text")).isCloseTo(0.0, EPS);
    }

    @Test
    @DisplayName("TC-06 Khối màu: z-score, cắt, thiếu đặc trưng")
    void TC06_colorBlock() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        // Kho §9.1: mean warmth 2.3333, std warmth 6.6500
        assertThat(ix.colorMean()[3]).isCloseTo(2.3333, EPS);
        assertThat(ix.colorStd()[3]).isCloseTo(6.6500, EPS);

        // z(A): [1.1112, 0.9806, 0.4629, 0.8521, 0.9806, 0.0, 0.8890, 0.3922, 0.8276, 0]
        double[] zA = ix.colorZ(1);
        assertThat(zA[0]).isCloseTo(1.1112, EPS);
        assertThat(zA[1]).isCloseTo(0.9806, EPS);
        assertThat(zA[2]).isCloseTo(0.4629, EPS);
        assertThat(zA[3]).isCloseTo(0.8521, EPS);
        assertThat(zA[4]).isCloseTo(0.9806, EPS);
        assertThat(zA[5]).isCloseTo(0.0, EPS);
        assertThat(zA[6]).isCloseTo(0.8890, EPS);
        assertThat(zA[7]).isCloseTo(0.3922, EPS);
        assertThat(zA[8]).isCloseTo(0.8276, EPS);
        assertThat(zA[9]).isEqualTo(0.0); // isMono std = 0 -> z = 0

        // Kho phụ 11 LUT: 10 LUT warmth = 0, 1 LUT warmth = 100
        List<Lut> luts11 = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            Lut l = new Lut(); l.setId(i);
            l.setColorFeature(RecommendFixtures.createColor(0, 0, 0, 0.0, 0, 0, 0, 0, 0, 0));
            luts11.add(l);
        }
        Lut outlier = new Lut(); outlier.setId(11);
        outlier.setColorFeature(RecommendFixtures.createColor(0, 0, 0, 100.0, 0, 0, 0, 0, 0, 0));
        luts11.add(outlier);

        LutVectorIndex ix11 = LutVectorIndex.build(luts11, props);
        assertThat(ix11.colorZ(11)[3]).isCloseTo(3.0, EPS); // clipped from 3.1623
        for (int i = 1; i <= 10; i++) {
            assertThat(ix11.colorZ(i)[3]).isCloseTo(-0.3162, EPS);
        }

        // Kho phụ thứ hai: Kho §9.1 + LUT D không có đặc trưng màu
        List<Lut> lutsWithD = new ArrayList<>(RecommendFixtures.create3Luts());
        Lut d = new Lut(); d.setId(4); d.setColorFeature(null);
        lutsWithD.add(d);

        LutVectorIndex ixD = LutVectorIndex.build(lutsWithD, props);
        assertThat(ixD.colorZ(4)).containsOnly(0.0);
        assertThat(ixD.colorMean()[3]).isCloseTo(2.3333, EPS);
        assertThat(ixD.colorStd()[3]).isCloseTo(6.6500, EPS);
    }

    @Test
    @DisplayName("TC-07 RBF, cosine rỗng, one-hot")
    void TC07_rbfEmptyCosineOneHot() {
        double[] z1 = new double[]{1, 0, 0, 0, 0, 0, 0, 0, 0, 0};
        double[] z2 = new double[]{0, 1, 0, 0, 0, 0, 0, 0, 0, 0};
        assertThat(SimilarityService.rbf(z1, z2)).isCloseTo(0.904837, EPS); // e^-0.1
        assertThat(SimilarityService.rbf(z1, z1)).isCloseTo(1.0, EPS);

        // LUT X có tiêu đề toàn từ dừng "Của Và", mô tả rỗng -> textVector rỗng -> blockSims(X, X).text = 0
        Lut x = new Lut(); x.setId(100); x.setTitle("Của Và"); x.setDescription("");
        LutVectorIndex ixX = LutVectorIndex.build(List.of(x), new RecommendProperties());
        assertThat(ixX.textVector(100)).isEmpty();
        assertThat(similarityService.blockSims(ixX, 100, 100).get("text")).isEqualTo(0.0);

        // Style & Creator one-hot
        Lut lut1 = new Lut(); lut1.setId(101); lut1.setStyle("am-ap"); lut1.setCreatorId(10);
        Lut lut2 = new Lut(); lut2.setId(102); lut2.setStyle("am-ap"); lut2.setCreatorId(20);
        Lut lut3 = new Lut(); lut3.setId(103); lut3.setStyle("lanh"); lut3.setCreatorId(10);

        LutVectorIndex ixOneHot = LutVectorIndex.build(List.of(lut1, lut2, lut3), new RecommendProperties());
        Map<String, Double> sims12 = similarityService.blockSims(ixOneHot, 101, 102);
        assertThat(sims12.get("style")).isEqualTo(1.0);
        assertThat(sims12.get("creator")).isEqualTo(0.0);

        Map<String, Double> sims13 = similarityService.blockSims(ixOneHot, 101, 103);
        assertThat(sims13.get("style")).isEqualTo(0.0);
        assertThat(sims13.get("creator")).isEqualTo(1.0);
    }

    @Test
    @DisplayName("TC-14: LutVectorIndex.item")
    void tc14_itemVectors() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        ItemVector item1 = ix.item(1);
        assertThat(item1).isNotNull();
        assertThat(item1.id()).isEqualTo(1);
        assertThat(item1.premium()).isTrue();
        assertThat(item1.publishedTime()).isEqualTo(luts.get(0).getPublishedTime());
        assertThat(ix.title(1)).isEqualTo(luts.get(0).getTitle());
        assertThat(item1.style()).isEqualTo(luts.get(0).getStyle());
        assertThat(item1.creatorId()).isEqualTo(luts.get(0).getCreatorId());
        assertThat(item1.tag()).isEqualTo(ix.tagVector(1));
        assertThat(item1.category()).isEqualTo(ix.categoryVector(1));
        assertThat(item1.text()).isEqualTo(ix.textVector(1));
        assertThat(item1.color()).isEqualTo(ix.colorZ(1));

        assertThat(ix.isPremium(1)).isTrue();
        assertThat(ix.isPremium(2)).isFalse();
        assertThat(ix.publishedTime(1)).isEqualTo(luts.get(0).getPublishedTime());

        List<ItemVector> allItems = ix.items();
        assertThat(allItems).extracting(ItemVector::id).containsExactlyElementsOf(ix.ids());

        assertThat(ix.item(99)).isNull();
    }
}
