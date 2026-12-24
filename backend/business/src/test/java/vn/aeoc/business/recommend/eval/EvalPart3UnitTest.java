package vn.aeoc.business.recommend.eval;

import org.junit.jupiter.api.Test;
import vn.aeoc.base.config.extention.paging.Page;
import vn.aeoc.base.config.extention.paging.Pageable;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.eval.stats.*;
import vn.aeoc.business.recommend.repository.RecEvalRunRepository;
import vn.aeoc.business.recommend.repository.RecEvalTestRepository;
import vn.aeoc.business.recommend.service.RecEvalRunService;
import vn.aeoc.entity.data.mysql.recommend.*;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

public class EvalPart3UnitTest {

    @Test
    void test_TC01_NormalDistTwoSidedP() {
        // z = 0 -> 1.0
        assertThat(NormalDist.twoSidedP(0.0)).isEqualTo(1.0);

        // z = 1.959964 -> 0.0500000 (± 1e-6)
        assertThat(NormalDist.twoSidedP(1.959964)).isCloseTo(0.0500000, within(1e-6));

        // z = 1.5767649936829102 -> 0.11484960926328619 (± 1e-7)
        assertThat(NormalDist.twoSidedP(1.5767649936829102)).isCloseTo(0.11484960926328619, within(1e-7));

        // z = -2.324750847131945 -> 0.020085286672471173 (± 1e-7)
        assertThat(NormalDist.twoSidedP(-2.324750847131945)).isCloseTo(0.020085286672471173, within(1e-7));

        // z = 10 -> 1.523970604832119e-23 (sai số tương đối <= 1e-5)
        double p10 = NormalDist.twoSidedP(10.0);
        double target10 = 1.523970604832119e-23;
        double relErr10 = Math.abs(p10 - target10) / target10;
        assertThat(relErr10).isLessThanOrEqualTo(1e-5);

        // z = 40 -> [0, 1e-300], không NaN
        double p40 = NormalDist.twoSidedP(40.0);
        assertThat(Double.isNaN(p40)).isFalse();
        assertThat(p40).isBetween(0.0, 1e-300);
    }

    @Test
    void test_TC02_WilcoxonSignedRank() {
        // Ca (a)
        double[] a1 = {0.50, 0.80, 0.20, 0.60, 0.30, 0.00, 0.40, 1.00};
        double[] b1 = {0.50, 0.65, 0.25, 0.40, 0.10, 0.10, 0.40, 0.70};
        WilcoxonSignedRank.Result r1 = WilcoxonSignedRank.test(a1, b1);
        assertThat(r1.nonZeroCount()).isEqualTo(6);
        assertThat(r1.wPlus()).isEqualTo(18.0);
        assertThat(r1.z()).isCloseTo(1.5767649936829102, within(1e-9));
        assertThat(r1.pValue()).isCloseTo(0.11484960926328619, within(1e-9));

        // Ca (b)
        double[] a2 = {0.0, 0.1, 0.0, 0.2, 0.0, 0.0, 0.3, 0.0, 0.1, 0.0};
        double[] b2 = {0.3, 0.4, 0.2, 0.2, 0.5, 0.1, 0.6, 0.4, 0.0, 0.0};
        WilcoxonSignedRank.Result r2 = WilcoxonSignedRank.test(a2, b2);
        assertThat(r2.nonZeroCount()).isEqualTo(8);
        assertThat(r2.wPlus()).isEqualTo(1.5);
        assertThat(r2.z()).isCloseTo(-2.324750847131945, within(1e-9));
        assertThat(r2.pValue()).isCloseTo(0.020085286672471173, within(1e-9));

        // Ca (c)
        double[] a3 = {0.1, 0.2};
        double[] b3 = {0.1, 0.2};
        WilcoxonSignedRank.Result r3 = WilcoxonSignedRank.test(a3, b3);
        assertThat(r3.nonZeroCount()).isEqualTo(0);
        assertThat(r3.wPlus()).isEqualTo(0.0);
        assertThat(r3.z()).isEqualTo(0.0);
        assertThat(r3.pValue()).isEqualTo(1.0);

        // Độ dài khác nhau
        assertThatThrownBy(() -> WilcoxonSignedRank.test(new double[]{1, 2, 3}, new double[]{1, 2}))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void test_TC03_HolmCorrection() {
        // [0.01, 0.04, 0.03, 0.005] -> [0.03, 0.06, 0.06, 0.02]
        double[] p1 = {0.01, 0.04, 0.03, 0.005};
        double[] adj1 = HolmCorrection.adjust(p1);
        assertThat(adj1[0]).isCloseTo(0.03, within(1e-12));
        assertThat(adj1[1]).isCloseTo(0.06, within(1e-12));
        assertThat(adj1[2]).isCloseTo(0.06, within(1e-12));
        assertThat(adj1[3]).isCloseTo(0.02, within(1e-12));

        // [0.2, 0.0004, 0.6, 0.012, 0.03] -> [0.4, 0.002, 0.6, 0.048, 0.09]
        double[] p2 = {0.2, 0.0004, 0.6, 0.012, 0.03};
        double[] adj2 = HolmCorrection.adjust(p2);
        assertThat(adj2[0]).isCloseTo(0.4, within(1e-12));
        assertThat(adj2[1]).isCloseTo(0.002, within(1e-12));
        assertThat(adj2[2]).isCloseTo(0.6, within(1e-12));
        assertThat(adj2[3]).isCloseTo(0.048, within(1e-12));
        assertThat(adj2[4]).isCloseTo(0.09, within(1e-12));

        // [0.03] -> [0.03]
        double[] p3 = {0.03};
        double[] adj3 = HolmCorrection.adjust(p3);
        assertThat(adj3[0]).isCloseTo(0.03, within(1e-12));
    }

    @Test
    void test_TC04_BootstrapCi() {
        // (1) d = [0.2 x 50], B = 1000 -> [0.2, 0.2]
        double[] dConst = new double[50];
        Arrays.fill(dConst, 0.2);
        double[] ci1 = BootstrapCi.ci(dConst, 1000, 42L);
        assertThat(ci1[0]).isCloseTo(0.2, within(1e-12));
        assertThat(ci1[1]).isCloseTo(0.2, within(1e-12));

        // (2) percentile với means = 1/1000 ... 1000/1000 -> [0.026, 0.975]
        double[] means1000 = new double[1000];
        for (int i = 0; i < 1000; i++) {
            means1000[i] = (i + 1) / 1000.0;
        }
        double[] perc1000 = BootstrapCi.percentile(means1000);
        assertThat(perc1000[0]).isCloseTo(0.026, within(1e-12));
        assertThat(perc1000[1]).isCloseTo(0.975, within(1e-12));

        // (3) percentile với B = 100 (means = 1/100 ... 100/100) -> [0.03, 0.98]
        double[] means100 = new double[100];
        for (int i = 0; i < 100; i++) {
            means100[i] = (i + 1) / 100.0;
        }
        double[] perc100 = BootstrapCi.percentile(means100);
        assertThat(perc100[0]).isCloseTo(0.03, within(1e-12));
        assertThat(perc100[1]).isCloseTo(0.98, within(1e-12));

        // (4) d ngẫu nhiên 200 phần tử, seed 42 gọi 2 lần, seed 7
        SplittableRandom r = new SplittableRandom(12345);
        double[] dRand = new double[200];
        double sum = 0.0;
        for (int i = 0; i < 200; i++) {
            dRand[i] = r.nextDouble(-1.0, 1.0);
            sum += dRand[i];
        }
        double meanD = sum / 200.0;

        double[] ci42_a = BootstrapCi.ci(dRand, 1000, 42L);
        double[] ci42_b = BootstrapCi.ci(dRand, 1000, 42L);
        assertThat(ci42_a).isEqualTo(ci42_b);
        assertThat(ci42_a[0]).isLessThanOrEqualTo(meanD);
        assertThat(ci42_a[1]).isGreaterThanOrEqualTo(meanD);

        double[] ci7 = BootstrapCi.ci(dRand, 1000, 7L);
        assertThat(ci7[0]).isNotEqualTo(ci42_a[0]);

        // (5) d rỗng -> [0, 0]
        double[] ciEmpty = BootstrapCi.ci(new double[0], 1000, 42L);
        assertThat(ciEmpty).containsExactly(0.0, 0.0);
    }

    @Test
    void test_TC05_SeedStats() {
        // [0.10, 0.12, 0.14] -> mean 0.12, std 0.02
        List<Double> v1 = List.of(0.10, 0.12, 0.14);
        assertThat(SeedStats.mean(v1)).isCloseTo(0.12, within(1e-12));
        assertThat(SeedStats.sampleStd(v1)).isCloseTo(0.02, within(1e-12));

        // [0.5] -> mean 0.5, std null
        List<Double> v2 = List.of(0.5);
        assertThat(SeedStats.mean(v2)).isEqualTo(0.5);
        assertThat(SeedStats.sampleStd(v2)).isNull();

        // [0.0880, 0.0860] -> std 0.0014142...
        List<Double> v3 = List.of(0.0880, 0.0860);
        assertThat(SeedStats.sampleStd(v3)).isCloseTo(0.00141421356, within(1e-7));
    }

    @Test
    void test_TC06_PairedTestsHandCalculation() {
        // §9.1 (c):
        // Hạt giống 1: userIds [1, 2, 3], cbf-full [0.5, 0.0, 0.2], popular [0.1, 0.0, 0.4], m-mau [0.5, 0.0, 0.2]
        SeedPerUser s1 = new SeedPerUser(1L, new int[]{1, 2, 3}, Map.of(
                "cbf-full", new double[]{0.5, 0.0, 0.2},
                "popular", new double[]{0.1, 0.0, 0.4},
                "m-mau", new double[]{0.5, 0.0, 0.2}
        ), 10);

        // Hạt giống 2: userIds [1, 2], cbf-full [0.3, 0.0], popular [0.3, 0.1], m-mau [0.3, 0.0]
        SeedPerUser s2 = new SeedPerUser(2L, new int[]{1, 2}, Map.of(
                "cbf-full", new double[]{0.3, 0.0},
                "popular", new double[]{0.3, 0.1},
                "m-mau", new double[]{0.3, 0.0}
        ), 10);

        EvalProperties p = new EvalProperties();
        p.setSeeds(List.of(1L, 2L));
        p.setAlgorithms(List.of("popular", "cbf-full", "m-mau"));
        p.setScenarios(List.of("standard"));
        p.setKValues(List.of(10));
        p.setBootstrap(1000);
        p.setAlpha(0.05);

        List<RecEvalTest> tests = PairedTests.build(List.of(s1, s2), p, "20261112-test", LocalDateTime.now());
        assertThat(tests).hasSize(2);

        // Test 0: popular
        RecEvalTest tPop = tests.get(0);
        assertThat(tPop.getAlgorithmB()).isEqualTo("popular");
        assertThat(tPop.getPairCount()).isEqualTo(5);
        assertThat(tPop.getNonZeroCount()).isEqualTo(3);
        assertThat(tPop.getMeanA()).isEqualTo(0.2);
        assertThat(tPop.getMeanB()).isEqualTo(0.18);
        assertThat(tPop.getMeanDiff()).isEqualTo(0.02);
        assertThat(tPop.getRelChange()).isEqualTo(11.1);
        assertThat(tPop.getWPlus()).isEqualTo(3.0);
        assertThat(tPop.getZ()).isEqualTo(0.0);
        assertThat(tPop.getPValue()).isEqualTo(1.0);
        assertThat(tPop.getPHolm()).isEqualTo(1.0);
        assertThat(tPop.getConclusion()).isEqualTo("no-diff");
        assertThat(tPop.getCiLow()).isLessThanOrEqualTo(0.02);
        assertThat(tPop.getCiHigh()).isGreaterThanOrEqualTo(0.02);
        assertThat(tPop.getParams()).containsEntry("holmFamilySize", 2);
        assertThat(tPop.getParams()).containsEntry("bootstrap", 1000);
        assertThat(tPop.getParams()).containsEntry("bootstrapSeed", 42);

        // Test 1: m-mau
        RecEvalTest tMau = tests.get(1);
        assertThat(tMau.getAlgorithmB()).isEqualTo("m-mau");
        assertThat(tMau.getPairCount()).isEqualTo(5);
        assertThat(tMau.getNonZeroCount()).isEqualTo(0);
        assertThat(tMau.getMeanA()).isEqualTo(0.2);
        assertThat(tMau.getMeanB()).isEqualTo(0.2);
        assertThat(tMau.getMeanDiff()).isEqualTo(0.0);
        assertThat(tMau.getRelChange()).isEqualTo(0.0);
        assertThat(tMau.getWPlus()).isEqualTo(0.0);
        assertThat(tMau.getZ()).isEqualTo(0.0);
        assertThat(tMau.getPValue()).isEqualTo(1.0);
        assertThat(tMau.getPHolm()).isEqualTo(1.0);
        assertThat(tMau.getConclusion()).isEqualTo("no-diff");
        assertThat(tMau.getCiLow()).isEqualTo(0.0);
        assertThat(tMau.getCiHigh()).isEqualTo(0.0);

        // Đổi userIds của m-mau ở hạt giống 2 thành [2, 1] -> IllegalStateException
        SeedPerUser s2Mismatch = new SeedPerUser(2L, Map.of(
                "cbf-full", new int[]{1, 2},
                "popular", new int[]{1, 2},
                "m-mau", new int[]{2, 1}
        ), Map.of(
                "cbf-full", new double[]{0.3, 0.0},
                "popular", new double[]{0.3, 0.1},
                "m-mau", new double[]{0.3, 0.0}
        ), 10);
        assertThatThrownBy(() -> PairedTests.build(List.of(s1, s2Mismatch), p, "20261112-test", LocalDateTime.now()))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void test_TC07_EvalReportWriter() {
        // Dữ liệu §9.1 (d)
        // 4 dòng standard: (42, popular), (42, cbf-full), (7, popular), (7, cbf-full)
        Map<String, Double> m42Pop = Map.of(
                "precision", 0.0880, "recall", 0.6400, "ndcg", 0.3600, "hitRate", 0.7200,
                "ild", 1.0200, "styles", 6.2000, "coverage", 0.1000, "novelty", 3.1000,
                "newLutHit", 0.0300, "newLutRecall", 0.0300
        );
        Map<String, Double> m7Pop = Map.of(
                "precision", 0.0860, "recall", 0.6200, "ndcg", 0.3500, "hitRate", 0.7000,
                "ild", 1.0000, "styles", 6.0000, "coverage", 0.1200, "novelty", 3.0200,
                "newLutHit", 0.0500, "newLutRecall", 0.0100
        );
        Map<String, Double> m42Cbf = Map.of(
                "precision", 0.1000, "recall", 0.1000, "ndcg", 0.0600, "hitRate", 0.1000,
                "ild", 0.1000, "styles", 0.1000, "coverage", 0.1000, "novelty", 0.1000,
                "newLutHit", 0.1000, "newLutRecall", 0.1000
        );
        Map<String, Double> m7Cbf = Map.of(
                "precision", 0.1000, "recall", 0.1000, "ndcg", 0.0700, "hitRate", 0.1000,
                "ild", 0.1000, "styles", 0.1000, "coverage", 0.1000, "novelty", 0.1000,
                "newLutHit", 0.1000, "newLutRecall", 0.1000
        );

        RecEvalRun r1 = RecEvalRun.builder()
                .id(1).batchCode("20261113-000000").dataset("D1-sim").algorithm("popular").scenario("standard")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10), "newLutDays", 14))
                .metrics(Map.of("10", m42Pop)).userCount(343).build();

        RecEvalRun r2 = RecEvalRun.builder()
                .id(2).batchCode("20261113-000000").dataset("D1-sim").algorithm("cbf-full").scenario("standard")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10), "newLutDays", 14))
                .metrics(Map.of("10", m42Cbf)).userCount(343).build();

        RecEvalRun r3 = RecEvalRun.builder()
                .id(3).batchCode("20261113-000000").dataset("D1-sim").algorithm("popular").scenario("standard")
                .params(Map.of("seed", 7L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10), "newLutDays", 14))
                .metrics(Map.of("10", m7Pop)).userCount(343).build();

        RecEvalRun r4 = RecEvalRun.builder()
                .id(4).batchCode("20261113-000000").dataset("D1-sim").algorithm("cbf-full").scenario("standard")
                .params(Map.of("seed", 7L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10), "newLutDays", 14))
                .metrics(Map.of("10", m7Cbf)).userCount(343).build();

        RecEvalTest testPop = RecEvalTest.builder()
                .batchCode("20261113-000000").scenario("standard").metric("ndcg").k(10)
                .algorithmA("cbf-full").algorithmB("popular")
                .seedCount(2).pairCount(686).nonZeroCount(500)
                .meanA(0.0650).meanB(0.3550).meanDiff(-0.2896).ciLow(-0.3010).ciHigh(-0.2785).relChange(-81.6)
                .wPlus(100.0).z(-20.0).pValue(1e-50).pHolm(1e-50).conclusion("worse")
                .params(Map.of("holmFamilySize", 1, "alpha", 0.05, "bootstrap", 1000))
                .build();

        String md = EvalReportWriter.render(List.of(r1, r2, r3, r4), List.of(testPop));

        // Kiểm tra các dòng nguyên văn §9.1 (d)
        assertThat(md).contains("# Kết quả đánh giá gợi ý · lô 20261113-000000");
        assertThat(md).contains("D1-sim · 300 LUT · 500 người mô phỏng · 2 hạt giống (42, 7) · K = 10");
        assertThat(md).contains("Số liệu là trung bình trên các hạt giống, độ lệch chuẩn trong ngoặc.");
        assertThat(md).contains("## Bảng 8.1. So sánh với baseline (K = 10)");
        assertThat(md).contains("| B2 Phổ biến | 0,0870 (0,0014) | 0,6300 (0,0141) | 0,3550 (0,0071) | 0,7100 (0,0141) | 1,0100 (0,0141) | 6,10 (0,14) | 0,1100 (0,0141) | 3,06 (0,06) |");
        assertThat(md).contains("| M CBF đủ đặc trưng | 0,1000 (0,0000) | 0,1000 (0,0000) | 0,0650 (0,0071) | 0,1000 (0,0000) | 0,1000 (0,0000) | 0,10 (0,00) | 0,1000 (0,0000) | 0,10 (0,00) |");
        assertThat(md).contains("Người được tính mỗi hạt giống: 343, 343.");
        assertThat(md).contains("## Bảng 8.2. Kiểm định (NDCG@10)");
        assertThat(md).contains("Wilcoxon có dấu theo cặp trên 686 cặp (hạt giống, người dùng), hiệu chỉnh Holm cho 1 phép so sánh, mức ý nghĩa 0,05; khoảng tin cậy 95% bằng bootstrap 1000 lần.");
        assertThat(md).contains("| M với B2 | -0,2896 | [-0,3010; -0,2785] | -81,6% | < 0,001 | M kém hơn |");
        assertThat(md).contains("## Bảng 8.5. LUT mới (K = 10)");
        assertThat(md).contains("| B2 Phổ biến | 0,0400 (0,0141) | 0,0200 (0,0141) |");
        assertThat(md).contains("| M CBF đủ đặc trưng | 0,1000 (0,0000) | 0,1000 (0,0000) |");

        assertThat(md).doesNotContain("## Bảng 8.3");
        assertThat(md).doesNotContain("## Bảng 8.4");
        assertThat(md).doesNotContain("## Tinh chỉnh theo hạt giống");
        assertThat(md).endsWith("\n");
        assertThat(md.endsWith("\n\n")).isFalse();

        // Bản 1 hạt giống
        String mdSingle = EvalReportWriter.render(List.of(r1, r2), List.of());
        assertThat(mdSingle).contains("Lô chỉ có 1 hạt giống nên không có độ lệch chuẩn.");
        assertThat(mdSingle).contains("0,0880");
        assertThat(mdSingle).doesNotContain("## Bảng 8.2");
    }

    @Test
    void test_TC08_EvalSummaryBuilder() {
        // Runs giả: lô có standard, cold-user-5, cold-user-0, zzz xen kẽ;
        // thuật toán m-kb, cbf-full, popular, xyz;
        // một dòng thiếu newLutHit; một (kịch bản, thuật toán) chỉ một hạt giống
        Map<String, Double> mFull = Map.of("precision", 0.1, "ndcg", 0.05, "newLutHit", 0.02);
        Map<String, Double> mNoNew = Map.of("precision", 0.12, "ndcg", 0.06);

        RecEvalRun r1 = RecEvalRun.builder()
                .id(1).batchCode("B1").dataset("D1-sim").algorithm("m-kb").scenario("cold-user-5")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10)))
                .metrics(Map.of("10", mFull)).userCount(100).build();

        RecEvalRun r2 = RecEvalRun.builder()
                .id(2).batchCode("B1").dataset("D1-sim").algorithm("cbf-full").scenario("standard")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10)))
                .metrics(Map.of("10", mFull)).userCount(200).build();

        RecEvalRun r3 = RecEvalRun.builder()
                .id(3).batchCode("B1").dataset("D1-sim").algorithm("popular").scenario("cold-user-0")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10)))
                .metrics(Map.of("10", mFull)).userCount(150).build();

        RecEvalRun r4 = RecEvalRun.builder()
                .id(4).batchCode("B1").dataset("D1-sim").algorithm("xyz").scenario("zzz")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10)))
                .metrics(Map.of("10", mFull)).userCount(300).build();

        RecEvalRun r5 = RecEvalRun.builder()
                .id(5).batchCode("B1").dataset("D1-sim").algorithm("cbf-full").scenario("standard")
                .params(Map.of("seed", 7L, "lutCount", 300, "simUserCount", 500, "kValues", List.of(10)))
                .metrics(Map.of("10", mNoNew)).userCount(210).build();

        RecEvalSummary summary = EvalSummaryBuilder.build(List.of(r1, r2, r3, r4, r5), List.of());

        // Thứ tự scenarios: standard, cold-user-0, cold-user-5, zzz
        List<String> scNames = summary.getScenarios().stream().map(RecEvalSummary.ScenarioSummary::getScenario).toList();
        assertThat(scNames).containsExactly("standard", "cold-user-0", "cold-user-5", "zzz");

        // Dòng cbf-full standard có 2 hạt giống, nhưng hạt giống 7 thiếu newLutHit -> bị bỏ
        RecEvalSummary.ScenarioSummary stdSc = summary.getScenarios().get(0);
        RecEvalSummary.AlgorithmSummary cbfRow = stdSc.getRows().get(0);
        assertThat(cbfRow.getAlgorithm()).isEqualTo("cbf-full");
        assertThat(cbfRow.getSeedCount()).isEqualTo(2);
        assertThat(cbfRow.getMetrics().get("10")).containsKey("precision");
        assertThat(cbfRow.getMetrics().get("10")).containsKey("ndcg");
        assertThat(cbfRow.getMetrics().get("10")).doesNotContainKey("newLutHit");

        // Hạt giống 1 dòng (m-kb ở cold-user-5) không có std
        RecEvalSummary.ScenarioSummary cold5Sc = summary.getScenarios().get(2);
        RecEvalSummary.AlgorithmSummary mkbRow = cold5Sc.getRows().get(0);
        assertThat(mkbRow.getAlgorithm()).isEqualTo("m-kb");
        assertThat(mkbRow.getSeedCount()).isEqualTo(1);
        assertThat(mkbRow.getMetrics().get("10").get("ndcg").getStd()).isNull();
    }

    @Test
    void test_TC09_EvalRunnerAndPairedTestsSmall() {
        // luts 80, users 60, tune-trials 30, seeds [7, 42]
        EvalProperties p = new EvalProperties();
        p.setLuts(80);
        p.setUsers(60);
        p.setSeeds(List.of(7L, 42L));
        p.setTuneTrials(30);

        RecommendProperties rp = new RecommendProperties();
        EvalRunner runner = new EvalRunner(rp);

        // (1) Chạy hai hạt giống, build tests
        List<RecEvalRun> runs1 = new ArrayList<>();
        List<SeedPerUser> perUsers1 = new ArrayList<>();
        for (Long s : p.getSeeds()) {
            var res = runner.runWithReport(s, p, "20261112-test1");
            runs1.addAll(res.runs());
            if (res.perUser() != null) {
                perUsers1.add(res.perUser());
            }
        }
        assertThat(runs1).hasSize(56);
        List<RecEvalTest> tests1 = PairedTests.build(perUsers1, p, "20261112-test1", LocalDateTime.now());
        assertThat(tests1).hasSize(9);

        // Kiểm tra thứ tự và các thuộc tính tests
        List<String> expectedComparison = List.of(
                "popular", "cbf-tag", "m-mau", "m-the", "m-giam", "m-mmr", "m-kb", "m-tron", "m-mac-dinh"
        );
        int totalStdUsers = runs1.stream()
                .filter(r -> "standard".equals(r.getScenario()) && "cbf-full".equals(r.getAlgorithm()))
                .mapToInt(RecEvalRun::getUserCount)
                .sum();

        for (int i = 0; i < 9; i++) {
            RecEvalTest t = tests1.get(i);
            assertThat(t.getAlgorithmB()).isEqualTo(expectedComparison.get(i));
            assertThat(t.getPairCount()).isEqualTo(totalStdUsers);
            assertThat(t.getSeedCount()).isEqualTo(2);
            assertThat(t.getPHolm()).isGreaterThanOrEqualTo(t.getPValue());
            assertThat(t.getCiLow()).isLessThanOrEqualTo(t.getMeanDiff() + 1e-4);
            assertThat(t.getCiHigh()).isGreaterThanOrEqualTo(t.getMeanDiff() - 1e-4);
        }

        // (2) Chạy lại -> giống hệt trừ elapsedMs, createdTime
        List<RecEvalRun> runs2 = new ArrayList<>();
        List<SeedPerUser> perUsers2 = new ArrayList<>();
        for (Long s : p.getSeeds()) {
            var res = runner.runWithReport(s, p, "20261112-test2");
            runs2.addAll(res.runs());
            if (res.perUser() != null) {
                perUsers2.add(res.perUser());
            }
        }
        List<RecEvalTest> tests2 = PairedTests.build(perUsers2, p, "20261112-test2", LocalDateTime.now());
        assertThat(tests2).hasSize(9);
        for (int i = 0; i < 9; i++) {
            RecEvalTest tA = tests1.get(i);
            RecEvalTest tB = tests2.get(i);
            assertThat(tA.getMeanA()).isEqualTo(tB.getMeanA());
            assertThat(tA.getMeanB()).isEqualTo(tB.getMeanB());
            assertThat(tA.getMeanDiff()).isEqualTo(tB.getMeanDiff());
            assertThat(tA.getConclusion()).isEqualTo(tB.getConclusion());
        }

        // (3) Chạy riêng seed 7 -> 28 dòng giống hệt 28 dòng của seed 7 ở (1)
        EvalProperties p7 = new EvalProperties();
        p7.setLuts(80);
        p7.setUsers(60);
        p7.setSeeds(List.of(7L));
        p7.setTuneTrials(30);
        var res7 = runner.runWithReport(7L, p7, "20261112-test7");
        assertThat(res7.runs()).hasSize(28);

        List<RecEvalRun> seed7RunsFrom1 = runs1.stream()
                .filter(r -> Long.valueOf(7L).equals(r.getParams().get("seed")))
                .toList();
        assertThat(seed7RunsFrom1).hasSize(28);

        for (int i = 0; i < 28; i++) {
            RecEvalRun rA = seed7RunsFrom1.get(i);
            RecEvalRun rB = res7.runs().get(i);
            assertThat(rA.getAlgorithm()).isEqualTo(rB.getAlgorithm());
            assertThat(rA.getScenario()).isEqualTo(rB.getScenario());
            assertThat(rA.getUserCount()).isEqualTo(rB.getUserCount());
            assertThat(rA.getMetrics()).isEqualTo(rB.getMetrics());
        }
    }

    @Test
    void test_TC10_EvalPropertiesValidate() {
        EvalProperties p = new EvalProperties();
        assertThat(p.validate()).isEmpty();
        assertThat(p.getSeeds()).containsExactly(42L, 7L, 123L, 2026L, 4242L);
        assertThat(p.getBootstrap()).isEqualTo(1000);
        assertThat(p.getAlpha()).isEqualTo(0.05);

        // bootstrap 99 / 10001
        p.setBootstrap(99);
        assertThat(p.validate()).contains("eval.bootstrap");
        p.setBootstrap(10001);
        assertThat(p.validate()).contains("eval.bootstrap");
        p.setBootstrap(1000);

        // alpha 0 / 0.3
        p.setAlpha(0.0);
        assertThat(p.validate()).contains("eval.alpha");
        p.setAlpha(0.3);
        assertThat(p.validate()).contains("eval.alpha");
        p.setAlpha(0.05);

        assertThat(p.validate()).isEmpty();
    }

    @Test
    void test_TC11_RecEvalRunService() {
        RecEvalRunRepository runRepo = mock(RecEvalRunRepository.class);
        RecEvalTestRepository testRepo = mock(RecEvalTestRepository.class);
        QueryExecutor qe = new QueryExecutor(Runnable::run);
        RecEvalRunService service = new RecEvalRunService(runRepo, testRepo, qe);

        // batches
        when(runRepo.countBatches()).thenReturn(2L);
        when(runRepo.batchCodes(any())).thenReturn(List.of("batch-1", "batch-2"));
        when(testRepo.batchesWithTests(any())).thenReturn(Set.of("batch-1"));

        RecEvalRun r1 = RecEvalRun.builder().id(1).batchCode("batch-1").dataset("D1-sim").scenario("standard")
                .params(Map.of("seed", 42L, "lutCount", 300, "simUserCount", 500)).createdTime(LocalDateTime.now()).build();
        RecEvalRun r2 = RecEvalRun.builder().id(2).batchCode("batch-2").dataset("D1-sim").scenario("standard")
                .params(Map.of("seed", 7L, "lutCount", 300, "simUserCount", 500)).createdTime(LocalDateTime.now()).build();
        when(runRepo.listByBatches(any())).thenReturn(List.of(r1, r2));

        Page<RecEvalBatch> batchPage = service.batches(1, 20);
        assertThat(batchPage.getTotal()).isEqualTo(2L);
        assertThat(batchPage.getItems()).hasSize(2);
        assertThat(batchPage.getItems().get(0).getHasTests()).isTrue();
        assertThat(batchPage.getItems().get(1).getHasTests()).isFalse();

        // summary & report trim & 404
        assertThatThrownBy(() -> service.summary(null))
                .isInstanceOf(AppException.class)
                .hasMessage("Không tìm thấy lô đánh giá");
        assertThatThrownBy(() -> service.summary("   "))
                .isInstanceOf(AppException.class)
                .hasMessage("Không tìm thấy lô đánh giá");
        when(runRepo.listByBatch("khong-co")).thenReturn(List.of());
        assertThatThrownBy(() -> service.summary("khong-co"))
                .isInstanceOf(AppException.class)
                .hasMessage("Không tìm thấy lô đánh giá");
        assertThatThrownBy(() -> service.report("khong-co"))
                .isInstanceOf(AppException.class)
                .hasMessage("Không tìm thấy lô đánh giá");

        // saveBatch(runs, tests)
        service.saveBatch(List.of(r1), List.of());
        verify(runRepo).insertAll(any());
    }
}
