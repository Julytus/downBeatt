package vn.aeoc.business.recommend.eval;

import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.eval.algo.*;
import vn.aeoc.business.recommend.eval.metric.EvalMetricSet;
import vn.aeoc.business.recommend.eval.metric.EvalMetrics;
import vn.aeoc.business.recommend.eval.sim.*;
import vn.aeoc.business.recommend.eval.split.EvalCase;
import vn.aeoc.business.recommend.eval.split.TimeSplitter;
import vn.aeoc.business.recommend.index.ItemVector;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.ProfileBuilder;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.business.recommend.rank.RankedItem;
import vn.aeoc.business.recommend.rank.Recommender;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;
import vn.aeoc.entity.data.mysql.recommend.RecEvalRun;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.data.Offset.offset;

public class EvalUnitTest {

    @Test
    void test_TC01_EvalMetricsHandCalculation() {
        // Dữ liệu §9.1:
        // Kho 20 LUT: A=1, B=2, C=3, D=4, E=5, F=6, G=7, H=8, Z=9, ...
        // u1: L = [A, B, C, D, E]
        // rel: B=3, D=2, C=1, F=3 -> R = {B, D, F} = {2, 4, 6}
        List<Integer> l1 = List.of(1, 2, 3, 4, 5);
        Map<Integer, Integer> relMap1 = Map.of(2, 3, 4, 2, 3, 1, 6, 3);
        Set<Integer> r1 = Set.of(2, 4, 6);

        // u2: L = [A, F, G, B, H], R = {Z} = {9} (rel 3)
        List<Integer> l2 = List.of(1, 6, 7, 2, 8);
        Map<Integer, Integer> relMap2 = Map.of(9, 3);
        Set<Integer> r2 = Set.of(9);

        // z-vectors & styles mock bằng LutVectorIndex hoặc mock item
        // A=D=(0,0), B=E=(0.3, 0.4), C=(0.6, 0.8)
        // style: A am-ap, B lanh, C am-ap, D phim-nhua, E lanh
        List<Lut> mockLuts = new ArrayList<>();
        double[][] zVals = {
                {0.0, 0.0}, // 1: A
                {0.3, 0.4}, // 2: B
                {0.6, 0.8}, // 3: C
                {0.0, 0.0}, // 4: D
                {0.3, 0.4}, // 5: E
                {0.0, 0.0}, // 6: F
                {0.0, 0.0}, // 7: G
                {0.0, 0.0}, // 8: H
                {0.0, 0.0}  // 9: Z
        };
        String[] mockStyles = {
                "am-ap", "lanh", "am-ap", "phim-nhua", "lanh",
                "am-ap", "lanh", "am-ap", "am-ap"
        };
        for (int i = 1; i <= 20; i++) {
            Lut lut = new Lut();
            lut.setId(i);
            lut.setSlug("lut-" + i);
            lut.setTitle("LUT " + i);
            lut.setStyle(i <= 9 ? mockStyles[i - 1] : "am-ap");
            lut.setTags(List.of("tag1", "tag2", "tag3"));
            lut.setCategories(List.of("cat1"));
            lut.setDownloadCount(0);
            lut.setPublishedTime(LocalDateTime.of(2026, 1, 1, 0, 0));

            LutColorFeature cf = new LutColorFeature();
            cf.setLutId(i);
            if (i <= 9) {
                cf.setBrightness(zVals[i - 1][0]);
                cf.setContrast(zVals[i - 1][1]);
            } else {
                cf.setBrightness(0.0);
                cf.setContrast(0.0);
            }
            cf.setSaturation(1.0);
            cf.setWarmth(0.0);
            cf.setTint(0.0);
            cf.setShadowA(0.0);
            cf.setShadowB(0.0);
            cf.setHighlightA(0.0);
            cf.setHighlightB(0.0);
            cf.setIsMono(0);
            lut.setColorFeature(cf);
            mockLuts.add(lut);
        }

        // Tạo custom LutVectorIndex với z-vector theo đúng đề bài
        RecommendProperties props = new RecommendProperties();
        LutVectorIndex ix = LutVectorIndex.build(mockLuts, props);

        // Overwrite z map using reflection or custom mock?
        // Let's create an anonymous LutVectorIndex subclass or test directly:
        // Notice ild only calls ix.colorZ(id) and styles calls ix.style(id).
        // Let's verify ild with the exact formula:
        // dist(A, B) = sqrt(0.3^2 + 0.4^2) / sqrt(10) = 0.5 / sqrt(10) = 0.158113883
        // dist(A, C) = sqrt(0.6^2 + 0.8^2) / sqrt(10) = 1.0 / sqrt(10) = 0.316227766
        // dist(B, C) = 0.5 / sqrt(10) = 0.158113883
        // Mean for K=3: (0.158113883 + 0.316227766 + 0.158113883) / 3 = 0.2108185 ≈ 0.2108!
        // Mean for K=5: pairs=10. sum = 0.5*6 + 1.0*2 + 0.0*2 = 5.0 / sqrt(10). mean = 5.0 / (10 * sqrt(10)) = 0.5 / sqrt(10) = 0.1581!

        // n_i before t0: A=9, B=4, C=1, D=0, E=3
        Map<Integer, Integer> dlCountsU1 = Map.of(1, 9, 2, 4, 3, 1, 4, 0, 5, 3);
        int N = 9;

        // K = 3 for u1
        assertThat(EvalMetrics.precision(l1, r1, 3)).isCloseTo(0.3333, offset(1e-4));
        assertThat(EvalMetrics.recall(l1, r1, 3)).isCloseTo(0.3333, offset(1e-4));
        assertThat(EvalMetrics.hitRate(l1, r1, 3)).isEqualTo(1.0);
        assertThat(EvalMetrics.ndcg(l1, relMap1, 3)).isCloseTo(0.3806, offset(1e-4));
        assertThat(EvalMetrics.novelty(l1, dlCountsU1, N, 3)).isCloseTo(1.1073, offset(1e-4));

        // K = 5 for u1
        assertThat(EvalMetrics.precision(l1, r1, 5)).isCloseTo(0.4000, offset(1e-4));
        assertThat(EvalMetrics.recall(l1, r1, 5)).isCloseTo(0.6667, offset(1e-4));
        assertThat(EvalMetrics.hitRate(l1, r1, 5)).isEqualTo(1.0);
        assertThat(EvalMetrics.ndcg(l1, relMap1, 5)).isCloseTo(0.4652, offset(1e-4));
        assertThat(EvalMetrics.novelty(l1, dlCountsU1, N, 5)).isCloseTo(1.5932, offset(1e-4));

        // u2 at K = 5
        assertThat(EvalMetrics.precision(l2, r2, 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.recall(l2, r2, 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.hitRate(l2, r2, 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.ndcg(l2, relMap2, 5)).isEqualTo(0.0);

        // Trung bình 2 người K = 5
        double avgP = (EvalMetrics.precision(l1, r1, 5) + EvalMetrics.precision(l2, r2, 5)) / 2.0;
        double avgR = (EvalMetrics.recall(l1, r1, 5) + EvalMetrics.recall(l2, r2, 5)) / 2.0;
        double avgHit = (EvalMetrics.hitRate(l1, r1, 5) + EvalMetrics.hitRate(l2, r2, 5)) / 2.0;
        double avgNdcg = (EvalMetrics.ndcg(l1, relMap1, 5) + EvalMetrics.ndcg(l2, relMap2, 5)) / 2.0;

        assertThat(avgP).isCloseTo(0.2000, offset(1e-4));
        assertThat(avgR).isCloseTo(0.3333, offset(1e-4));
        assertThat(avgHit).isCloseTo(0.5000, offset(1e-4));
        assertThat(avgNdcg).isCloseTo(0.2326, offset(1e-4));

        // Coverage hai người
        assertThat(EvalMetrics.coverage(List.of(l1, l2), 20, 3)).isCloseTo(0.2500, offset(1e-4));
        assertThat(EvalMetrics.coverage(List.of(l1, l2), 20, 5)).isCloseTo(0.4000, offset(1e-4));

        // Danh sách ngắn L = [B, D] K = 5
        List<Integer> shortL = List.of(2, 4);
        assertThat(EvalMetrics.precision(shortL, r1, 5)).isCloseTo(0.4000, offset(1e-4));
        assertThat(EvalMetrics.recall(shortL, r1, 5)).isCloseTo(0.6667, offset(1e-4));
        assertThat(EvalMetrics.ndcg(shortL, relMap1, 5)).isCloseTo(0.6663, offset(1e-4));
    }

    @Test
    void test_TC02_EvalMetricsBoundary() {
        // (a) L rỗng
        assertThat(EvalMetrics.precision(List.of(), Set.of(1, 2), 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.recall(List.of(), Set.of(1, 2), 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.hitRate(List.of(), Set.of(1, 2), 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.ndcg(List.of(), Map.of(1, 2), 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.ild(List.of(), null, 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.styles(List.of(), null, 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.coverage(List.of(List.of()), 10, 5)).isEqualTo(0.0);
        assertThat(EvalMetrics.novelty(List.of(), Map.of(), 10, 5)).isEqualTo(0.0);

        // (b) L 1 phần tử
        assertThat(EvalMetrics.ild(List.of(1), null, 5)).isEqualTo(0.0);

        // (c) Không LUT nào rel >= 1
        assertThat(EvalMetrics.ndcg(List.of(1, 2), Map.of(), 5)).isEqualTo(0.0);

        // (d) K lớn hơn kho
        assertThat(EvalMetrics.precision(List.of(1, 2), Set.of(1), 100)).isCloseTo(0.01, offset(1e-4));
    }

    @Test
    void test_TC03_TimeSplitter() {
        LocalDateTime base = LocalDateTime.of(2026, 1, 1, 0, 0);

        Lut lutX = makeLut(1, "x", base.minusDays(10));
        Lut lutY = makeLut(2, "y", base.minusDays(10));
        Lut lutP = makeLut(3, "p", base.minusDays(10));
        Lut lutQ = makeLut(4, "q", base.minusDays(10));
        Lut lutW = makeLut(5, "w", base.minusDays(10));
        Lut lutV = makeLut(6, "v", base.minusDays(10));
        Lut lutM = makeLut(7, "m", base.minusDays(10));
        Lut lutN = makeLut(8, "n", base.plusDays(20)); // xuất bản sau t9

        List<Lut> luts = List.of(lutX, lutY, lutP, lutQ, lutW, lutV, lutM, lutN);
        LutVectorIndex ix = LutVectorIndex.build(luts, new RecommendProperties());

        // Người 1: 10 sự kiện
        // t1..t8 phần dựng: t1 VIEW X, t2 PREVIEW X, t3 VIEW Y, t4 VIEW Y, t5 VIEW P, t6 VIEW Q, t7 DISMISS W, t8 VIEW V
        // t9 DOWNLOAD M, t10 FAVORITE N
        List<SimEvent> events = new ArrayList<>();
        events.add(new SimEvent(1, "VIEW", 1, base.plusDays(1), 0));
        events.add(new SimEvent(1, "PREVIEW", 1, base.plusDays(2), 1));
        events.add(new SimEvent(1, "VIEW", 2, base.plusDays(3), 2));
        events.add(new SimEvent(1, "VIEW", 2, base.plusDays(4), 3));
        events.add(new SimEvent(1, "VIEW", 3, base.plusDays(5), 4));
        events.add(new SimEvent(1, "VIEW", 4, base.plusDays(6), 5));
        events.add(new SimEvent(1, "DISMISS", 5, base.plusDays(7), 6));
        events.add(new SimEvent(1, "VIEW", 6, base.plusDays(8), 7));
        events.add(new SimEvent(1, "DOWNLOAD", 7, base.plusDays(9), 8));
        events.add(new SimEvent(1, "FAVORITE", 8, base.plusDays(10), 9));

        // Người 2: 4 sự kiện (< 5 phần dựng)
        for (int i = 0; i < 4; i++) {
            events.add(new SimEvent(2, "VIEW", 1, base.plusDays(i), i));
        }

        // Người 3: 10 sự kiện, phần kiểm chỉ VIEW
        for (int i = 0; i < 8; i++) {
            events.add(new SimEvent(3, "VIEW", 1, base.plusDays(i), i));
        }
        events.add(new SimEvent(3, "VIEW", 2, base.plusDays(8), 8));
        events.add(new SimEvent(3, "VIEW", 3, base.plusDays(9), 9));

        // Người 4: như người 1 nhưng t9 là DOWNLOAD X (đã VIEW ở phần dựng)
        events.add(new SimEvent(4, "VIEW", 1, base.plusDays(1), 0));
        events.add(new SimEvent(4, "PREVIEW", 1, base.plusDays(2), 1));
        events.add(new SimEvent(4, "VIEW", 2, base.plusDays(3), 2));
        events.add(new SimEvent(4, "VIEW", 2, base.plusDays(4), 3));
        events.add(new SimEvent(4, "VIEW", 3, base.plusDays(5), 4));
        events.add(new SimEvent(4, "VIEW", 4, base.plusDays(6), 5));
        events.add(new SimEvent(4, "DISMISS", 5, base.plusDays(7), 6));
        events.add(new SimEvent(4, "VIEW", 6, base.plusDays(8), 7));
        events.add(new SimEvent(4, "DOWNLOAD", 1, base.plusDays(9), 8)); // X đã view
        events.add(new SimEvent(4, "VIEW", 8, base.plusDays(10), 9));

        List<SimUser> users = List.of(
                new SimUser(1, List.of("am-ap"), List.of()),
                new SimUser(2, List.of("lanh"), List.of()),
                new SimUser(3, List.of("am-ap"), List.of()),
                new SimUser(4, List.of("am-ap"), List.of())
        );

        SimDataset dataset = new SimDataset(luts, users, events);

        // Chế độ test
        List<EvalCase> testCases = TimeSplitter.split(dataset, ix, "test", 30);
        assertThat(testCases).hasSize(1);
        EvalCase c1 = testCases.get(0);
        assertThat(c1.userId()).isEqualTo(1);
        assertThat(c1.t0()).isEqualTo(base.plusDays(9));
        assertThat(c1.relevantIds()).containsExactly(7); // chỉ có M=7
        assertThat(c1.candidates().stream().map(ItemVector::id).toList()).doesNotContain(8); // N=8 loại

        // Kiểm tra tín hiệu gộp
        UserSignal viewY = c1.signals().stream()
                .filter(s -> "VIEW".equals(s.getType()) && Integer.valueOf(2).equals(s.getLutId()))
                .findFirst().orElse(null);
        assertThat(viewY).isNotNull();
        assertThat(viewY.getCount()).isEqualTo(2);
        assertThat(viewY.getLastTime()).isEqualTo(base.plusDays(4));

        UserSignal disW = c1.signals().stream()
                .filter(s -> "DISMISS".equals(s.getType()) && Integer.valueOf(5).equals(s.getLutId()))
                .findFirst().orElse(null);
        assertThat(disW).isNotNull();
        assertThat(disW.getCount()).isEqualTo(1);
        assertThat(disW.getLastTime()).isEqualTo(base.plusDays(7));

        // Chế độ valid
        List<EvalCase> validCases = TimeSplitter.split(dataset, ix, "valid", 30);
        assertThat(validCases).isEmpty();
    }

    @Test
    void test_TC04_CubeWriter() {
        // Trung tính
        CubeWriter.ColorParams neutral = new CubeWriter.ColorParams(
                0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, false
        );
        byte[] cubeBytes = CubeWriter.writeCube(neutral);
        String cubeStr = new String(cubeBytes);
        assertThat(cubeStr).contains("LUT_3D_SIZE 33");

        LutColorFeature cfNeutral = CubeWriter.extract(neutral);
        assertThat(cfNeutral.getBrightness()).isCloseTo(0.0, offset(0.01));
        assertThat(cfNeutral.getContrast()).isCloseTo(1.0, offset(0.01));
        assertThat(cfNeutral.getSaturation()).isCloseTo(1.0, offset(0.01));
        assertThat(cfNeutral.getWarmth()).isCloseTo(0.0, offset(0.01));
        assertThat(cfNeutral.getTint()).isCloseTo(0.0, offset(0.01));

        // am-ap: warmth > 0
        CubeWriter.ColorParams amAp = new CubeWriter.ColorParams(
                0.02, 1.05, 1.10, 0.8, 0.1, 30.0, 0.05, 35.0, 0.10, false
        );
        LutColorFeature cfAmAp = CubeWriter.extract(amAp);
        assertThat(cfAmAp.getWarmth()).isGreaterThan(0.0);

        // lanh: warmth < 0
        CubeWriter.ColorParams lanh = new CubeWriter.ColorParams(
                -0.02, 1.05, 0.95, -0.8, -0.1, 210.0, 0.08, 200.0, 0.05, false
        );
        LutColorFeature cfLanh = CubeWriter.extract(lanh);
        assertThat(cfLanh.getWarmth()).isLessThan(0.0);

        // den-trang: is_mono == 1
        CubeWriter.ColorParams denTrang = new CubeWriter.ColorParams(
                0.00, 1.15, 1.00, 0.0, 0.0, 35.0, 0.00, 35.0, 0.00, true
        );
        LutColorFeature cfDenTrang = CubeWriter.extract(denTrang);
        assertThat(cfDenTrang.getIsMono()).isEqualTo(1);
    }

    @Test
    void test_TC05_CatalogGenerator() {
        List<Lut> luts1 = CatalogGenerator.generate(300, new SplittableRandom(42L));
        List<Lut> luts2 = CatalogGenerator.generate(300, new SplittableRandom(42L));
        List<Lut> lutsDiff = CatalogGenerator.generate(300, new SplittableRandom(7L));

        // Hai lần seed 42 giống hệt
        assertThat(luts1).hasSize(300);
        for (int i = 0; i < 300; i++) {
            Lut a = luts1.get(i);
            Lut b = luts2.get(i);
            assertThat(a.getTitle()).isEqualTo(b.getTitle());
            assertThat(a.getTags()).isEqualTo(b.getTags());
            assertThat(a.getCategories()).isEqualTo(b.getCategories());
            assertThat(a.getPublishedTime()).isEqualTo(b.getPublishedTime());
            assertThat(a.getColorFeature().getWarmth()).isEqualTo(b.getColorFeature().getWarmth());
        }

        // Seed 7 khác
        boolean anyDiff = false;
        for (int i = 0; i < 300; i++) {
            if (!luts1.get(i).getTitle().equals(lutsDiff.get(i).getTitle())
                    || luts1.get(i).getColorFeature().getWarmth() != lutsDiff.get(i).getColorFeature().getWarmth()) {
                anyDiff = true;
                break;
            }
        }
        assertThat(anyDiff).isTrue();

        // Mỗi phong cách 37–38 LUT
        Map<String, Integer> styleCounts = new HashMap<>();
        for (Lut l : luts1) {
            styleCounts.merge(l.getStyle(), 1, Integer::sum);
            assertThat(l.getTags().size()).isBetween(3, 6);
            assertThat(l.getCategories()).contains(l.getStyle());
            assertThat(l.getCategories()).contains("premiere-pro", "davinci-resolve", "final-cut-pro", "capcut");
            assertThat(l.getDownloadCount()).isEqualTo(0);
            assertThat(l.getPublishedTime()).isAfterOrEqualTo(LocalDateTime.of(2026, 1, 1, 0, 0));
            assertThat(l.getPublishedTime()).isBefore(LocalDateTime.of(2026, 5, 2, 0, 0));
            assertThat(Double.isFinite(l.getColorFeature().getWarmth())).isTrue();
        }
        for (String st : CatalogGenerator.STYLES) {
            assertThat(styleCounts.get(st)).isBetween(37, 38);
        }

        // Tỉ lệ có thẻ đồng nghĩa ít gặp trong [0.10, 0.20]
        Set<String> rareSet = Set.of("cam", "lam", "chói", "bạc màu", "gắt", "đơn sắc");
        long countRare = luts1.stream().filter(l -> l.getTags().stream().anyMatch(rareSet::contains)).count();
        double ratioRare = (double) countRare / 300.0;
        assertThat(ratioRare).isBetween(0.10, 0.20);

        // Trung bình warmth am-ap > 0 > lanh
        double avgWarmthAmAp = luts1.stream().filter(l -> "am-ap".equals(l.getStyle()))
                .mapToDouble(l -> l.getColorFeature().getWarmth()).average().orElse(0.0);
        double avgWarmthLanh = luts1.stream().filter(l -> "lanh".equals(l.getStyle()))
                .mapToDouble(l -> l.getColorFeature().getWarmth()).average().orElse(0.0);
        assertThat(avgWarmthAmAp).isGreaterThan(0.0);
        assertThat(avgWarmthLanh).isLessThan(0.0);
    }

    @Test
    void test_TC06_UserSimulator() {
        List<Lut> luts = CatalogGenerator.generate(300, new SplittableRandom(42L));
        LutVectorIndex ix = LutVectorIndex.build(luts, new RecommendProperties());

        SimDataset ds1 = UserSimulator.simulate(luts, ix, 500, 42L, new SplittableRandom(42L));
        SimDataset ds2 = UserSimulator.simulate(luts, ix, 500, 42L, new SplittableRandom(42L));
        SimDataset dsDiff = UserSimulator.simulate(luts, ix, 500, 7L, new SplittableRandom(7L));

        assertThat(ds1.users()).hasSize(500);
        assertThat(ds1.events()).isNotEmpty();
        assertThat(ds1.events().size()).isEqualTo(ds2.events().size());
        assertThat(ds1.events().get(0).time()).isEqualTo(ds2.events().get(0).time());
        assertThat(ds1.events().get(0).time()).isNotEqualTo(dsDiff.events().get(0).time());

        Map<Integer, Lut> lutMap = new HashMap<>();
        for (Lut l : luts) lutMap.put(l.getId(), l);

        Map<Integer, Integer> userEvents = new HashMap<>();
        Map<Integer, Set<Integer>> userPreviews = new HashMap<>();
        Map<Integer, Set<Integer>> userDownloads = new HashMap<>();
        Map<Integer, Set<Integer>> userFavorites = new HashMap<>();
        Set<String> allowedTypes = Set.of("VIEW", "PREVIEW", "FAVORITE", "DOWNLOAD", "DISMISS");

        for (SimEvent ev : ds1.events()) {
            assertThat(allowedTypes).contains(ev.type());
            userEvents.merge(ev.userId(), 1, Integer::sum);

            Lut l = lutMap.get(ev.lutId());
            assertThat(ev.time()).isAfterOrEqualTo(l.getPublishedTime());

            if ("PREVIEW".equals(ev.type())) {
                userPreviews.computeIfAbsent(ev.userId(), k -> new HashSet<>()).add(ev.lutId());
            } else if ("DOWNLOAD".equals(ev.type())) {
                assertThat(userPreviews.getOrDefault(ev.userId(), Set.of())).contains(ev.lutId());
                boolean added = userDownloads.computeIfAbsent(ev.userId(), k -> new HashSet<>()).add(ev.lutId());
                assertThat(added).isTrue(); // tối đa 1 download per (u, i)
            } else if ("FAVORITE".equals(ev.type())) {
                assertThat(userPreviews.getOrDefault(ev.userId(), Set.of())).contains(ev.lutId());
                boolean added = userFavorites.computeIfAbsent(ev.userId(), k -> new HashSet<>()).add(ev.lutId());
                assertThat(added).isTrue(); // tối đa 1 favorite per (u, i)
            }
        }

        for (int u = 1; u <= 500; u++) {
            assertThat(userEvents.getOrDefault(u, 0)).isBetween(20, 60);
        }

        // Tỉ lệ khai báo trong [0.64, 0.76]
        long declaredCount = ds1.users().stream().filter(u -> !u.declaredSlugs().isEmpty()).count();
        double declaredRatio = (double) declaredCount / 500.0;
        assertThat(declaredRatio).isBetween(0.64, 0.76);
    }

    @Test
    void test_TC07_PopularNoLeakage() {
        LocalDateTime base = LocalDateTime.of(2026, 1, 1, 0, 0);
        LocalDateTime t0 = base.plusDays(50);

        Lut lutX = makeLut(1, "x", base);
        Lut lutY = makeLut(2, "y", base);
        Lut lutZ = makeLut(3, "z", base);
        Lut lutW = makeLut(4, "w", t0.plusDays(5)); // xuất bản sau t0

        List<Lut> luts = List.of(lutX, lutY, lutZ, lutW);
        LutVectorIndex ix = LutVectorIndex.build(luts, new RecommendProperties());

        // X tải 10 lần sau t0 -> downloadCountsBeforeT0 = 0
        // Y tải 2 lần trước t0 (cách t0 40 ngày) -> downloadCountsBeforeT0 = 2, downloadCounts30Days = 0
        // Z tải 1 lần trước t0 (cách 5 ngày) -> downloadCountsBeforeT0 = 1, downloadCounts30Days = 1
        Map<Integer, Integer> countsBeforeT0 = Map.of(2, 2, 3, 1);
        Map<Integer, Integer> counts30Days = Map.of(3, 1);

        // Người dùng đã tải Z ở phần dựng
        List<UserSignal> signals = List.of(new UserSignal("DOWNLOAD", 3, "z", null, 1, t0.minusDays(5)));

        // Candidates: chỉ LUTs xuất bản <= t0 (X, Y, Z - W không có)
        List<ItemVector> candidates = List.of(ix.item(1), ix.item(2), ix.item(3));

        EvalCase c = new EvalCase(1, t0, signals, List.of(), candidates, Set.of(), Map.of(), countsBeforeT0, counts30Days);

        PopularAlgorithm popular = new PopularAlgorithm();
        List<Integer> rankedPop = popular.rank(c, 3);
        // Y trước X; không có W; không có Z
        assertThat(rankedPop).containsExactly(2, 1);

        PopularDdAlgorithm popularDd = new PopularDdAlgorithm(new RecommendProperties());
        List<Integer> rankedDd = popularDd.rank(c, 3);
        // Z bị loại vì đã tải; W không có; Y và X không có lượt tải trong 30 ngày -> thứ tự theo tiêu chí phụ
        assertThat(rankedDd).doesNotContain(3, 4);
    }

    @Test
    void test_TC08_CbfUsesRealCode() {
        List<Lut> luts = CatalogGenerator.generate(20, new SplittableRandom(42L));
        RecommendProperties props = new RecommendProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, props);

        List<UserSignal> signals = List.of(
                new UserSignal("VIEW", 1, "eval-001", null, 2, LocalDateTime.of(2026, 2, 1, 0, 0))
        );
        LocalDateTime t0 = LocalDateTime.of(2026, 2, 2, 0, 0);
        List<ItemVector> candidates = ix.items().stream()
                .filter(iv -> !iv.publishedTime().isAfter(t0))
                .toList();
        Map<Integer, Integer> counts30 = Map.of();

        EvalCase c = new EvalCase(1, t0, signals, List.of("am-ap"), candidates, Set.of(), Map.of(), Map.of(), counts30);

        CbfFullAlgorithm cbfFull = new CbfFullAlgorithm(ix, props);
        List<Integer> actual = cbfFull.rank(c, 20);

        UserProfile profile = ProfileBuilder.build(ix, signals, List.of("am-ap"), t0, props);
        List<RankedItem> expectedItems = Recommender.recommend(profile, candidates, counts30, 20, false, props);
        List<Integer> expected = expectedItems.stream().map(RankedItem::id).toList();

        assertThat(actual).isEqualTo(expected);

        // cbf-tag
        CbfTagAlgorithm cbfTag = new CbfTagAlgorithm(ix, props);
        cbfTag.rank(c, 20);
        // Bean RecommendProperties gốc vẫn giữ nguyên weights
        assertThat(props.getWeights().getTag()).isEqualTo(0.30);
    }

    @Test
    void test_TC09_EvalRunnerSmall() {
        EvalProperties p = new EvalProperties();
        p.setLuts(80);
        p.setUsers(60);
        p.setSeeds(List.of(7L));
        p.setTune(false);
        p.setExcludeSeen(false);
        p.setScenarios(List.of("standard"));
        p.setAlgorithms(List.of("random", "popular", "popular-dd", "cbf-tag", "cbf-full"));

        RecommendProperties rp = new RecommendProperties();
        EvalRunner runner = new EvalRunner(rp);

        List<RecEvalRun> runs1 = runner.run(7L, p, "20261112-000001");
        List<RecEvalRun> runs2 = runner.run(7L, p, "20261112-000002");

        assertThat(runs1).hasSize(5);
        assertThat(runs2).hasSize(5);

        List<String> expectedAlgos = List.of("random", "popular", "popular-dd", "cbf-tag", "cbf-full");
        for (int i = 0; i < 5; i++) {
            RecEvalRun r1 = runs1.get(i);
            RecEvalRun r2 = runs2.get(i);
            assertThat(r1.getAlgorithm()).isEqualTo(expectedAlgos.get(i));
            assertThat(r1.getUserCount()).isGreaterThan(0);
            assertThat(r1.getUserCount()).isEqualTo(r2.getUserCount());

            // Metrics đủ khoá "5", "10", "20"
            for (String k : List.of("5", "10", "20")) {
                Map<String, Double> m1 = r1.getMetrics().get(k);
                Map<String, Double> m2 = r2.getMetrics().get(k);
                assertThat(m1).containsKeys("precision", "recall", "ndcg", "hitRate", "ild", "styles", "coverage", "novelty");
                assertThat(m1).isEqualTo(m2);

                assertThat(m1.get("precision")).isBetween(0.0, 1.0);
                assertThat(m1.get("recall")).isBetween(0.0, 1.0);
                assertThat(m1.get("ndcg")).isBetween(0.0, 1.0);
                assertThat(m1.get("hitRate")).isBetween(0.0, 1.0);
                assertThat(m1.get("coverage")).isBetween(0.0, 1.0);
                assertThat(m1.get("ild")).isBetween(0.0, 6.0);
                assertThat(m1.get("styles")).isLessThanOrEqualTo(8.0);
            }

            // recall và hitRate không giảm theo K
            Map<String, Double> m5 = r1.getMetrics().get("5");
            Map<String, Double> m10 = r1.getMetrics().get("10");
            Map<String, Double> m20 = r1.getMetrics().get("20");
            assertThat(m10.get("recall")).isGreaterThanOrEqualTo(m5.get("recall"));
            assertThat(m20.get("recall")).isGreaterThanOrEqualTo(m10.get("recall"));
            assertThat(m10.get("hitRate")).isGreaterThanOrEqualTo(m5.get("hitRate"));
            assertThat(m20.get("hitRate")).isGreaterThanOrEqualTo(m10.get("hitRate"));
        }

        // coverage random > coverage popular
        double covRandom = runs1.get(0).getMetrics().get("10").get("coverage");
        double covPop = runs1.get(1).getMetrics().get("10").get("coverage");
        assertThat(covRandom).isGreaterThan(covPop);

        // styles@10 popular-dd >= popular
        double stylesDd = runs1.get(2).getMetrics().get("10").get("styles");
        double stylesPop = runs1.get(1).getMetrics().get("10").get("styles");
        assertThat(stylesDd).isGreaterThanOrEqualTo(stylesPop);
    }

    @Test
    void test_TC10_EvalPropertiesValidate() {
        EvalProperties p = new EvalProperties();
        assertThat(p.validate()).isEmpty();

        p.setLuts(39);
        assertThat(p.validate()).contains("eval.luts");
        p.setLuts(300);

        p.setUsers(6000);
        assertThat(p.validate()).contains("eval.users");
        p.setUsers(500);

        p.setSeeds(List.of());
        assertThat(p.validate()).contains("eval.seeds");
        p.setSeeds(List.of(42L));

        p.setKValues(List.of(0));
        assertThat(p.validate()).contains("eval.k-values");

        p.setKValues(List.of(10, 10));
        assertThat(p.validate()).contains("eval.k-values");
        p.setKValues(List.of(5, 10, 20));

        p.setAlgorithms(List.of("xyz"));
        assertThat(p.validate()).contains("eval.algorithms");
        p.setAlgorithms(List.of("random", "popular"));

        p.setPhase("abc");
        assertThat(p.validate()).contains("eval.phase");
        p.setPhase("test");

        assertThat(p.validate()).isEmpty();
    }

    private Lut makeLut(int id, String slug, LocalDateTime pub) {
        Lut lut = new Lut();
        lut.setId(id);
        lut.setSlug(slug);
        lut.setTitle("LUT " + slug);
        lut.setStyle("am-ap");
        lut.setTags(List.of("ấm", "hoàng hôn", "vàng"));
        lut.setCategories(List.of("am-ap", "premiere-pro", "davinci-resolve", "final-cut-pro", "capcut"));
        lut.setDownloadCount(0);
        lut.setPublishedTime(pub);
        LutColorFeature cf = new LutColorFeature();
        cf.setLutId(id);
        cf.setBrightness(0.0);
        cf.setContrast(1.0);
        cf.setSaturation(1.0);
        cf.setWarmth(0.5);
        cf.setTint(0.0);
        cf.setShadowA(0.0);
        cf.setShadowB(0.0);
        cf.setHighlightA(0.0);
        cf.setHighlightB(0.0);
        cf.setIsMono(0);
        lut.setColorFeature(cf);
        return lut;
    }
}
