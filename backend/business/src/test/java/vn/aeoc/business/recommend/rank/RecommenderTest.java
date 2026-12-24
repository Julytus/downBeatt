package vn.aeoc.business.recommend.rank;

import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.ItemVector;
import vn.aeoc.business.recommend.profile.ProfileVector;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class RecommenderTest {

    private static final Offset<Double> EPS_3 = Offset.offset(0.001);

    @Test
    @DisplayName("TC-02: UT-10 DISMISS loại LUT và kéo hồ sơ ra xa")
    void tc02_dismissExclusionAndMmr() {
        // Signals: DOWNLOAD A (id 1), VIEW C (id 3), DISMISS D (id 4)
        List<UserSignal> signals = List.of(
                new UserSignal("DOWNLOAD", 1, "a", null, 1, LocalDateTime.now()),
                new UserSignal("VIEW", 3, "c", null, 1, LocalDateTime.now().minusDays(30)),
                new UserSignal("DISMISS", 4, "d", null, 1, LocalDateTime.now())
        );
        UserProfile p = new UserProfile("PROFILE", 0.0, 2, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(), signals, List.of(), null);

        Set<Integer> excluded = Recommender.excludedIds(p);
        assertThat(excluded).containsExactlyInAnyOrder(1, 4);

        // Vector P2 từ §9.1
        Map<String, Double> tagP2 = Map.of(
                "hoàng hôn", 0.3722,
                "ấm", 0.0744,
                "lạnh", 0.0304,
                "xanh", 0.0304,
                "đêm", 0.0304,
                "lá vàng", -0.2977
        );
        Map<String, Double> styleP2 = Map.of(
                "am-ap", 0.1053,
                "lanh", 0.0526
        );
        double[] colorP2 = new double[]{0.9727, 0.7091};
        ProfileVector profileVectorP2 = new ProfileVector(tagP2, Map.of(), styleP2, Map.of(), Map.of(), colorP2);

        double invSqrt2 = 1.0 / Math.sqrt(2.0);
        double invSqrt3 = 1.0 / Math.sqrt(3.0);

        ItemVector itemB = new ItemVector(2, "am-ap", 2, false, 0, null,
                Map.of("vàng", invSqrt3, "ấm", invSqrt3, "chân dung", invSqrt3), Map.of(), Map.of(), new double[]{1.5, 1.0});
        ItemVector itemC = new ItemVector(3, "lanh", 3, false, 0, null,
                Map.of("lạnh", invSqrt3, "xanh", invSqrt3, "đêm", invSqrt3), Map.of(), Map.of(), new double[]{-1.3, -0.2});
        ItemVector itemE = new ItemVector(5, "teal-orange", 5, false, 0, null,
                Map.of("cam", invSqrt2, "tương phản", invSqrt2), Map.of(), Map.of(), new double[]{0.9, 0.9});

        List<ItemVector> candidates = List.of(itemB, itemC, itemE);

        RecommendProperties props = new RecommendProperties();
        props.setWeights(new RecommendProperties.Weights(0.4, 0.3, 0.0, 0.3, 0.0, 0.0));

        // Kiểm tra score với P2: B 0.5778, E 0.2969, C 0.2446
        RecommendProperties.Weights w = props.normalizedWeights();
        assertThat(ScoreCalculator.score(profileVectorP2, itemB, w)).isCloseTo(0.5778, EPS_3);
        assertThat(ScoreCalculator.score(profileVectorP2, itemE, w)).isCloseTo(0.2969, EPS_3);
        assertThat(ScoreCalculator.score(profileVectorP2, itemC, w)).isCloseTo(0.2446, EPS_3);

        // λ = 1: B, E, C
        props.setMmrLambda(1.0);
        List<RankedItem> resLambda1 = Recommender.rankByProfile(profileVectorP2, candidates, 12, false, props);
        assertThat(resLambda1).extracting(RankedItem::id).containsExactly(2, 5, 3); // B, E, C

        // λ = 0.7: B, C, E (E bị phạt vì giống B)
        props.setMmrLambda(0.7);
        List<RankedItem> resLambda07 = Recommender.rankByProfile(profileVectorP2, candidates, 12, false, props);
        assertThat(resLambda07).extracting(RankedItem::id).containsExactly(2, 3, 5); // B, C, E
    }

    @Test
    @DisplayName("TC-03: UT-11 Quota Premium")
    void tc03_premiumQuota() {
        // 30 RankedItem: id 1–20 Premium score 0.90 … 0.71; id 21–30 miễn phí 0.50 … 0.41; simFn ≡ 0; λ = 0.7
        List<RankedItem> pool = new ArrayList<>();
        for (int i = 1; i <= 20; i++) {
            pool.add(new RankedItem(i, 0.90 - (i - 1) * 0.01, null, true, 0));
        }
        for (int i = 21; i <= 30; i++) {
            pool.add(new RankedItem(i, 0.50 - (i - 21) * 0.01, null, false, 0));
        }

        // k = 12, quota = 4 -> [1, 2, 3, 4, 21 ... 28] (đúng 4 Premium trên 12)
        List<RankedItem> mmr1 = Recommender.mmr(pool, (a, b) -> 0.0, 12, 0.7, 4);
        assertThat(mmr1).extracting(RankedItem::id)
                .containsExactly(1, 2, 3, 4, 21, 22, 23, 24, 25, 26, 27, 28);

        // k = 12, không giới hạn -> [1 ... 12]
        List<RankedItem> mmr2 = Recommender.mmr(pool, (a, b) -> 0.0, 12, 0.7, Integer.MAX_VALUE);
        assertThat(mmr2).extracting(RankedItem::id)
                .containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);

        // k = 24, quota = 8 -> [1 ... 8, 21 ... 30] (18 phần tử vì chỉ có 10 miễn phí)
        List<RankedItem> mmr3 = Recommender.mmr(pool, (a, b) -> 0.0, 24, 0.7, 8);
        assertThat(mmr3).extracting(RankedItem::id)
                .containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30);

        // premiumQuota(k, 0.34) với k = 1, 2, 3, 5, 6, 12, 24 -> 0, 0, 1, 1, 2, 4, 8
        assertThat(Recommender.premiumQuota(1, 0.34)).isEqualTo(0);
        assertThat(Recommender.premiumQuota(2, 0.34)).isEqualTo(0);
        assertThat(Recommender.premiumQuota(3, 0.34)).isEqualTo(1);
        assertThat(Recommender.premiumQuota(5, 0.34)).isEqualTo(1);
        assertThat(Recommender.premiumQuota(6, 0.34)).isEqualTo(2);
        assertThat(Recommender.premiumQuota(12, 0.34)).isEqualTo(4);
        assertThat(Recommender.premiumQuota(24, 0.34)).isEqualTo(8);
    }

    @Test
    @DisplayName("TC-04: Pool bổ sung LUT miễn phí")
    void tc04_poolReplenishFreeLuts() {
        // candidate-top = 5; id 1–5 Premium score 0.9 … 0.5; id 6–8 miễn phí 0.3, 0.2, 0.1; sim ≡ 0
        List<RankedItem> sorted = new ArrayList<>();
        sorted.add(new RankedItem(1, 0.9, null, true, 0));
        sorted.add(new RankedItem(2, 0.8, null, true, 0));
        sorted.add(new RankedItem(3, 0.7, null, true, 0));
        sorted.add(new RankedItem(4, 0.6, null, true, 0));
        sorted.add(new RankedItem(5, 0.5, null, true, 0));
        sorted.add(new RankedItem(6, 0.3, null, false, 0));
        sorted.add(new RankedItem(7, 0.2, null, false, 0));
        sorted.add(new RankedItem(8, 0.1, null, false, 0));

        // k = 4, quota = 1, premiumLimited = true
        List<RankedItem> poolLimited = Recommender.selectPool(sorted, 5, 4, true);
        assertThat(poolLimited).extracting(RankedItem::id).containsExactly(1, 2, 3, 4, 5, 6, 7, 8);
        List<RankedItem> resLimited = Recommender.mmr(poolLimited, (a, b) -> 0.0, 4, 0.7, 1);
        assertThat(resLimited).extracting(RankedItem::id).containsExactly(1, 6, 7, 8);

        // không giới hạn: premiumLimited = false
        List<RankedItem> poolUnlimited = Recommender.selectPool(sorted, 5, 4, false);
        assertThat(poolUnlimited).extracting(RankedItem::id).containsExactly(1, 2, 3, 4, 5);
        List<RankedItem> resUnlimited = Recommender.mmr(poolUnlimited, (a, b) -> 0.0, 4, 0.7, Integer.MAX_VALUE);
        assertThat(resUnlimited).extracting(RankedItem::id).containsExactly(1, 2, 3, 4);
    }

    @Test
    @DisplayName("TC-05: Hoà điểm")
    void tc05_tieBreaking() {
        // 3 phần tử cùng score 0.5, sim ≡ 0: (id 7, dc 10), (id 3, dc 10), (id 5, dc 99)
        List<RankedItem> pool = List.of(
                new RankedItem(7, 0.5, null, false, 10),
                new RankedItem(3, 0.5, null, false, 10),
                new RankedItem(5, 0.5, null, false, 99)
        );
        List<RankedItem> res = Recommender.mmr(pool, (a, b) -> 0.0, 3, 0.7, Integer.MAX_VALUE);
        assertThat(res).extracting(RankedItem::id).containsExactly(5, 3, 7);
    }

    @Test
    @DisplayName("TC-07: Xếp phổ biến xen kẽ phong cách, kho mới")
    void tc07_popularInterleaving() {
        // Bảng §9.2
        ItemVector item1 = new ItemVector(1, "a", 1, true, 100, LocalDateTime.of(2026, 1, 1, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector item2 = new ItemVector(2, "a", 1, false, 900, LocalDateTime.of(2026, 1, 2, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector item3 = new ItemVector(3, "b", 1, false, 50, LocalDateTime.of(2026, 1, 3, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector item4 = new ItemVector(4, "b", 1, true, 10, LocalDateTime.of(2026, 1, 4, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector item5 = new ItemVector(5, "c", 1, false, 800, LocalDateTime.of(2026, 1, 5, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector item6 = new ItemVector(6, "c", 1, false, 800, LocalDateTime.of(2026, 1, 6, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector item7 = new ItemVector(7, "a", 1, false, 0, LocalDateTime.of(2026, 1, 7, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);

        List<ItemVector> all = List.of(item1, item2, item3, item4, item5, item6, item7);
        Map<Integer, Integer> recentDownloads = Map.of(1, 5, 3, 3);
        RecommendProperties props = new RecommendProperties();

        // (a) k = 7 không giới hạn -> [1, 3, 6, 2, 4, 5, 7]
        List<RankedItem> resA = Recommender.rankPopular(all, recentDownloads, 7, false, props);
        assertThat(resA).extracting(RankedItem::id).containsExactly(1, 3, 6, 2, 4, 5, 7);

        // (b) k = 6 ratio 0.34 (quota 2) -> [1, 3, 6, 2, 4, 5]
        props.setPremiumMaxRatio(0.34);
        List<RankedItem> resB = Recommender.rankPopular(all, recentDownloads, 6, true, props);
        assertThat(resB).extracting(RankedItem::id).containsExactly(1, 3, 6, 2, 4, 5);

        // (c) k = 6 ratio 0.2 (quota 1) -> [1, 3, 6, 2, 5, 7] (bỏ 4)
        props.setPremiumMaxRatio(0.2);
        List<RankedItem> resC = Recommender.rankPopular(all, recentDownloads, 6, true, props);
        assertThat(resC).extracting(RankedItem::id).containsExactly(1, 3, 6, 2, 5, 7);

        // (d) bỏ id 3 -> thứ tự nhóm a, c, b -> [1, 6, 4, 2, 5, 7]
        List<ItemVector> without3 = List.of(item1, item2, item4, item5, item6, item7);
        List<RankedItem> resD = Recommender.rankPopular(without3, recentDownloads, 7, false, props);
        assertThat(resD).extracting(RankedItem::id).containsExactly(1, 6, 4, 2, 5, 7);

        // (e) mọi lượt tải 30 ngày và downloadCount = 0 -> theo mới nhất: nhóm a [7, 2, 1], c [6, 5], b [4, 3] -> [7, 6, 4, 2, 5, 3, 1]
        ItemVector it1 = new ItemVector(1, "a", 1, true, 0, LocalDateTime.of(2026, 1, 1, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector it2 = new ItemVector(2, "a", 1, false, 0, LocalDateTime.of(2026, 1, 2, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector it3 = new ItemVector(3, "b", 1, false, 0, LocalDateTime.of(2026, 1, 3, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector it4 = new ItemVector(4, "b", 1, true, 0, LocalDateTime.of(2026, 1, 4, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector it5 = new ItemVector(5, "c", 1, false, 0, LocalDateTime.of(2026, 1, 5, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector it6 = new ItemVector(6, "c", 1, false, 0, LocalDateTime.of(2026, 1, 6, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        ItemVector it7 = new ItemVector(7, "a", 1, false, 0, LocalDateTime.of(2026, 1, 7, 0, 0), Map.of(), Map.of(), Map.of(), new double[0]);
        List<ItemVector> allZero = List.of(it1, it2, it3, it4, it5, it6, it7);
        List<RankedItem> resE = Recommender.rankPopular(allZero, Map.of(), 7, false, props);
        assertThat(resE).extracting(RankedItem::id).containsExactly(7, 6, 4, 2, 5, 3, 1);
    }
}
