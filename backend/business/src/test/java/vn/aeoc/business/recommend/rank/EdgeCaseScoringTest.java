package vn.aeoc.business.recommend.rank;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.ItemVector;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.ProfileBuilder;
import vn.aeoc.business.recommend.profile.ProfileVector;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.data.Offset.offset;

/** Trường hợp biên của điểm người dùng – LUT: vector 0, phản hồi âm, độ lệch chuẩn bằng 0, thiếu nhãn. */
class EdgeCaseScoringTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 10, 12, 0);
    private final RecommendProperties props = RecommendFixtures.defaultProperties();
    private final LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

    private static UserSignal signal(String type, Integer lutId, String value) {
        return new UserSignal(type, lutId, null, value, 1, NOW);
    }

    private ItemVector item(LutVectorIndex index, int id) {
        return index.items().stream().filter(i -> i.id() == id).findFirst().orElseThrow();
    }

    @Test
    @DisplayName("Vector 0 hoặc rỗng: cosine bằng 0, không NaN")
    void zeroVectorGivesZeroCosine() {
        assertThat(ScoreCalculator.cosine(Map.of("a", 0.0), Map.of("a", 1.0))).isZero();
        assertThat(ScoreCalculator.cosine(Map.of(), Map.of("a", 1.0))).isZero();
        assertThat(ScoreCalculator.cosine(null, Map.of("a", 1.0))).isZero();
    }

    @Test
    @DisplayName("Hồ sơ rỗng: mọi LUT được 0 điểm")
    void emptyProfileScoresZero() {
        for (ItemVector iv : ix.items()) {
            assertThat(ScoreCalculator.score(ProfileVector.empty(), iv, props.normalizedWeights())).isZero();
        }
    }

    @Test
    @DisplayName("Chỉ DISMISS: hồ sơ nhãn âm, không có màu, chuyển sang phổ biến và loại LUT đã bỏ qua")
    void onlyDismissFallsBackToPopular() {
        UserProfile p = ProfileBuilder.build(ix, List.of(signal("DISMISS", 1, null)), List.of(), NOW, props);

        assertThat(p.strategy()).isEqualTo("POPULAR");
        assertThat(p.positiveLutCount()).isZero();
        assertThat(p.behavior().tag().values()).allMatch(v -> v < 0);
        assertThat(p.behavior().color()).isNull();

        List<RankedItem> ranked = Recommender.recommend(p, ix.items(), Map.of(), 10, false, props);
        assertThat(ranked).extracting(RankedItem::id).containsExactlyInAnyOrder(2, 3);
    }

    @Test
    @DisplayName("DISMISS kèm tín hiệu dương: khối nhãn có thể âm, điểm nằm trong [-0,75; 1]")
    void mixedNegativeProfileStaysInRange() {
        // VIEW C (+1) và DISMISS A (-4): B cùng phong cách với A nên bị kéo xuống dưới 0 ở khối phong cách
        UserProfile p = ProfileBuilder.build(ix,
                List.of(signal("VIEW", 3, null), signal("DISMISS", 1, null)), List.of(), NOW, props);
        assertThat(p.strategy()).isEqualTo("PROFILE");

        RecommendProperties.Weights w = props.normalizedWeights();
        Map<String, Double> parts = ScoreCalculator.contributions(p.mixed(), item(ix, 2), w);
        assertThat(parts.get("style")).isNegative();
        assertThat(parts.get("color")).isBetween(0.0, w.getColor());

        double min = -(1.0 - w.getColor());
        for (ItemVector iv : ix.items()) {
            assertThat(ScoreCalculator.score(p.mixed(), iv, w)).isFinite().isBetween(min, 1.0);
        }
        assertThat(ScoreCalculator.score(p.mixed(), item(ix, 3), w))
                .isGreaterThan(ScoreCalculator.score(p.mixed(), item(ix, 2), w));
    }

    @Test
    @DisplayName("VIEW và DISMISS triệt tiêu nhau: khối nhãn bằng 0, điểm chỉ còn khối màu")
    void cancellingSignalsLeaveOnlyColor() {
        RecommendProperties cancel = new RecommendProperties();
        cancel.setEvent(new RecommendProperties.EventWeights(1, 1, 1, 1, 1, 1, 1, -1));
        UserProfile p = ProfileBuilder.build(ix,
                List.of(signal("VIEW", 1, null), signal("DISMISS", 1, null)), List.of(), NOW, cancel);

        RecommendProperties.Weights w = props.normalizedWeights();
        Map<String, Double> parts = ScoreCalculator.contributions(p.mixed(), item(ix, 1), w);
        assertThat(parts.get("tag")).isZero();
        assertThat(parts.get("style")).isZero();
        assertThat(parts.get("color")).isCloseTo(w.getColor(), offset(1e-9));
    }

    @Test
    @DisplayName("Mọi LUT cùng đặc trưng màu (std = 0): z = 0, độ giống màu bằng 1")
    void zeroStdGivesZeroZ() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        luts.forEach(l -> l.setColorFeature(luts.get(0).getColorFeature()));
        LutVectorIndex same = LutVectorIndex.build(luts, props);

        for (int id : same.ids()) {
            assertThat(same.colorZ(id)).containsOnly(0.0);
        }
        assertThat(ScoreCalculator.rbf(same.colorZ(1), same.colorZ(3))).isEqualTo(1.0);
    }

    @Test
    @DisplayName("LUT thiếu thẻ, tác giả, phong cách, màu: vẫn dựng được, khối thiếu góp 0")
    void missingFieldsContributeZero() {
        List<Lut> luts = RecommendFixtures.create3Luts();
        Lut bare = luts.get(1);
        bare.setTags(null);
        bare.setCreatorId(null);
        bare.setStyle(null);
        bare.setColorFeature(null);
        LutVectorIndex index = LutVectorIndex.build(luts, props);

        UserProfile p = ProfileBuilder.build(index, List.of(signal("DOWNLOAD", 1, null)), List.of(), NOW, props);
        Map<String, Double> parts = ScoreCalculator.contributions(p.mixed(), item(index, 2), props.normalizedWeights());
        assertThat(parts.get("tag")).isZero();
        assertThat(parts.get("creator")).isZero();
        assertThat(parts.get("style")).isZero();
        assertThat(parts.values()).allMatch(Double::isFinite);
        assertThat(index.colorZ(2)).containsOnly(0.0);
    }

    @Test
    @DisplayName("n đếm LUT khác nhau có tín hiệu dương, không đếm số sự kiện")
    void coldStartCountsDistinctLuts() {
        UserProfile p = ProfileBuilder.build(ix, List.of(
                signal("VIEW", 1, null), signal("PREVIEW", 1, null), signal("DOWNLOAD", 1, null),
                signal("VIEW", 3, null), signal("DISMISS", 2, null)), List.of("lanh"), NOW, props);
        assertThat(p.positiveLutCount()).isEqualTo(2);
        assertThat(p.alpha()).isCloseTo(5.0 / 7.0, offset(1e-4));
    }
}
