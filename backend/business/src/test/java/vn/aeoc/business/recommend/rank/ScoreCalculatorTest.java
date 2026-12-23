package vn.aeoc.business.recommend.rank;

import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.ItemVector;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.ProfileBuilder;
import vn.aeoc.business.recommend.profile.ProfileVector;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.business.recommend.service.SimilarityService;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class ScoreCalculatorTest {

    private static final Offset<Double> EPS_3 = Offset.offset(0.001);
    private static final Offset<Double> EPS_4 = Offset.offset(0.0001);
    private static final Offset<Double> EPS_EXACT = Offset.offset(1e-9);

    @Test
    @DisplayName("TC-01: UT-12 ví dụ tính tay §7.7")
    void tc01_manualCalculationExample() {
        // Trọng số: tag 0.4, style 0.3, color 0.3, category 0, text 0, creator 0
        RecommendProperties props = new RecommendProperties();
        props.setWeights(new RecommendProperties.Weights(0.4, 0.3, 0.0, 0.3, 0.0, 0.0));
        RecommendProperties.Weights w = props.normalizedWeights();

        double invSqrt2 = 1.0 / Math.sqrt(2.0);
        double invSqrt3 = 1.0 / Math.sqrt(3.0);

        ItemVector itemA = new ItemVector(1, "am-ap", 1, false, 0, null,
                Map.of("hoàng hôn", invSqrt2, "ấm", invSqrt2), Map.of(), Map.of(), new double[]{1.2, 0.8});
        ItemVector itemB = new ItemVector(2, "am-ap", 2, false, 0, null,
                Map.of("vàng", invSqrt3, "ấm", invSqrt3, "chân dung", invSqrt3), Map.of(), Map.of(), new double[]{1.5, 1.0});
        ItemVector itemC = new ItemVector(3, "lanh", 3, false, 0, null,
                Map.of("lạnh", invSqrt3, "xanh", invSqrt3, "đêm", invSqrt3), Map.of(), Map.of(), new double[]{-1.3, -0.2});
        ItemVector itemD = new ItemVector(4, "am-ap", 4, false, 0, null,
                Map.of("ấm", invSqrt2, "lá vàng", invSqrt2), Map.of(), Map.of(), new double[]{1.0, 0.5});
        ItemVector itemE = new ItemVector(5, "teal-orange", 5, false, 0, null,
                Map.of("cam", invSqrt2, "tương phản", invSqrt2), Map.of(), Map.of(), new double[]{0.9, 0.9});

        List<ItemVector> all = List.of(itemA, itemB, itemC, itemD, itemE);

        // Vector P từ §9.1
        Map<String, Double> tagP = Map.of(
                "hoàng hôn", 0.6428,
                "ấm", 0.6428,
                "lạnh", 0.0525,
                "xanh", 0.0525,
                "đêm", 0.0525
        );
        Map<String, Double> styleP = Map.of(
                "am-ap", 0.9091,
                "lanh", 0.0909
        );
        double[] colorP = new double[]{0.9727, 0.7091};
        ProfileVector profileVectorP = new ProfileVector(tagP, Map.of(), styleP, Map.of(), Map.of(), colorP);

        // 1. Kiểm tra contributions và score với P
        Map<String, Double> contD = ScoreCalculator.contributions(profileVectorP, itemD, w);
        assertThat(contD.get("tag")).isCloseTo(0.1990, EPS_3);
        assertThat(contD.get("style")).isCloseTo(0.2985, EPS_3);
        assertThat(contD.get("color")).isCloseTo(0.2967, EPS_3);
        double scoreD = ScoreCalculator.score(profileVectorP, itemD, w);
        assertThat(scoreD).isCloseTo(0.7942, EPS_3);

        Map<String, Double> contB = ScoreCalculator.contributions(profileVectorP, itemB, w);
        assertThat(contB.get("tag")).isCloseTo(0.1625, EPS_3);
        assertThat(contB.get("style")).isCloseTo(0.2985, EPS_3);
        assertThat(contB.get("color")).isCloseTo(0.2740, EPS_3);
        double scoreB = ScoreCalculator.score(profileVectorP, itemB, w);
        assertThat(scoreB).isCloseTo(0.7350, EPS_3);

        Map<String, Double> contE = ScoreCalculator.contributions(profileVectorP, itemE, w);
        assertThat(contE.get("tag")).isCloseTo(0.0, EPS_3);
        assertThat(contE.get("style")).isCloseTo(0.0, EPS_3);
        assertThat(contE.get("color")).isCloseTo(0.2969, EPS_3);
        double scoreE = ScoreCalculator.score(profileVectorP, itemE, w);
        assertThat(scoreE).isCloseTo(0.2969, EPS_3);

        Map<String, Double> contC = ScoreCalculator.contributions(profileVectorP, itemC, w);
        assertThat(contC.get("tag")).isCloseTo(0.0398, EPS_3);
        assertThat(contC.get("style")).isCloseTo(0.0299, EPS_3);
        assertThat(contC.get("color")).isCloseTo(0.0671, EPS_3);
        double scoreC = ScoreCalculator.score(profileVectorP, itemC, w);
        assertThat(scoreC).isCloseTo(0.1367, EPS_3);

        // 2. Recommender.recommend với signals {DOWNLOAD A, VIEW C}
        List<UserSignal> signals = List.of(
                new UserSignal("DOWNLOAD", 1, "a", null, 1, LocalDateTime.now()),
                new UserSignal("VIEW", 3, "c", null, 1, LocalDateTime.now().minusDays(30))
        );
        UserProfile userProfile = new UserProfile("PROFILE", 0.0, 2, ProfileVector.empty(), profileVectorP, profileVectorP, signals, List.of(), null);

        // λ = 1
        props.setMmrLambda(1.0);
        List<RankedItem> recLambda1 = Recommender.recommend(userProfile, all, Map.of(), 12, false, props);
        assertThat(recLambda1).extracting(RankedItem::id).containsExactly(4, 2, 5, 3); // D, B, E, C; A không có

        // λ = 0.7
        props.setMmrLambda(0.7);
        List<RankedItem> recLambda07 = Recommender.recommend(userProfile, all, Map.of(), 12, false, props);
        assertThat(recLambda07).extracting(RankedItem::id).containsExactly(4, 2, 5, 3);
    }

    @Test
    @DisplayName("TC-06: ScoreCalculator khớp chỉ mục thật")
    void tc06_scoreCalculatorMatchesRealIndex() {
        List<Lut> luts = RecommendFixtures.create30Luts();
        RecommendProperties props = RecommendFixtures.defaultProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);
        SimilarityService simService = new SimilarityService();
        RecommendProperties.Weights w = props.normalizedWeights();

        // 1. itemSim(ix.item(i), ix.item(j)) mọi cặp bằng SimilarityService.sim(ix, i, j)
        for (int i : ix.ids()) {
            for (int j : ix.ids()) {
                double simExpected = simService.sim(ix, i, j);
                double simActual = ScoreCalculator.itemSim(ix.item(i), ix.item(j), w);
                assertThat(simActual).isCloseTo(simExpected, EPS_EXACT);
            }
        }

        // 2. score(P_A, x_B) với P dựng từ một DOWNLOAD A bằng SimilarityService.sim(A, B)
        LocalDateTime now = LocalDateTime.now();
        List<UserSignal> signalsA = List.of(new UserSignal("DOWNLOAD", 1, "slug1", null, 1, now));
        UserProfile profileA = ProfileBuilder.build(ix, signalsA, List.of(), now, props);
        double scoreAB = ScoreCalculator.score(profileA.mixed(), ix.item(2), w);
        double simAB = simService.sim(ix, 1, 2);
        assertThat(scoreAB).isCloseTo(simAB, EPS_EXACT);

        // 3. cosine có phần tử âm giữ nguyên dấu
        Map<String, Double> vecPos = Map.of("term", 1.0);
        Map<String, Double> vecNeg = Map.of("term", -1.0);
        assertThat(ScoreCalculator.cosine(vecPos, vecNeg)).isCloseTo(-1.0, EPS_EXACT);

        // 4. rbf(null, z) = 0
        assertThat(ScoreCalculator.rbf(null, new double[]{1.0, 2.0})).isEqualTo(0.0);
        assertThat(ScoreCalculator.rbf(new double[]{1.0, 2.0}, null)).isEqualTo(0.0);

        // 5. Profile rỗng -> score 0
        ProfileVector emptyP = ProfileVector.empty();
        assertThat(ScoreCalculator.score(emptyP, ix.item(1), w)).isEqualTo(0.0);
    }
}
