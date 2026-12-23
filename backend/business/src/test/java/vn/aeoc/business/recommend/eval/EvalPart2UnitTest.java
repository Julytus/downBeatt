package vn.aeoc.business.recommend.eval;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import vn.aeoc.base.config.extention.paging.Pageable;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.eval.algo.*;
import vn.aeoc.business.recommend.eval.metric.EvalMetrics;
import vn.aeoc.business.recommend.eval.sim.*;
import vn.aeoc.business.recommend.eval.split.EvalCase;
import vn.aeoc.business.recommend.eval.split.TimeSplitter;
import vn.aeoc.business.recommend.eval.tune.*;
import vn.aeoc.business.recommend.index.ItemVector;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.ProfileBuilder;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.business.recommend.rank.RankedItem;
import vn.aeoc.business.recommend.rank.Recommender;
import vn.aeoc.business.recommend.repository.RecEvalRunRepository;
import vn.aeoc.business.recommend.service.RecEvalRunService;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;
import vn.aeoc.entity.data.mysql.recommend.RecEvalRun;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.data.Offset.offset;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

public class EvalPart2UnitTest {

    @Test
    void test_TC01_WeightSampler() {
        RecommendProperties.Weights defaultWeights = new RecommendProperties.Weights(0.30, 0.25, 0.15, 0.15, 0.10, 0.05);

        List<RecommendProperties.Weights> s1 = WeightSampler.sample(defaultWeights, 500, new SplittableRandom(42L));
        List<RecommendProperties.Weights> s2 = WeightSampler.sample(defaultWeights, 500, new SplittableRandom(42L));
        List<RecommendProperties.Weights> sDiff = WeightSampler.sample(defaultWeights, 500, new SplittableRandom(7L));

        assertThat(s1).hasSize(500);
        assertThat(s2).hasSize(500);

        // 500 bộ khác nhau
        Set<String> distinctSet = new HashSet<>();
        for (RecommendProperties.Weights w : s1) {
            String repr = String.format(Locale.US, "%.4f,%.4f,%.4f,%.4f,%.4f,%.4f",
                    w.getTag(), w.getColor(), w.getCategory(), w.getStyle(), w.getText(), w.getCreator());
            distinctSet.add(repr);
        }
        assertThat(distinctSet).hasSize(500);

        // Bộ 0: mặc định chuẩn hoá
        RecommendProperties.Weights w0 = s1.get(0);
        assertThat(w0.getTag()).isCloseTo(0.30, offset(1e-9));
        assertThat(w0.getColor()).isCloseTo(0.25, offset(1e-9));
        assertThat(w0.getCategory()).isCloseTo(0.15, offset(1e-9));
        assertThat(w0.getStyle()).isCloseTo(0.15, offset(1e-9));
        assertThat(w0.getText()).isCloseTo(0.10, offset(1e-9));
        assertThat(w0.getCreator()).isCloseTo(0.05, offset(1e-9));

        // Mọi bộ khác: 6 số không âm, mỗi số * 20 là số nguyên (sai số 1e-9), tổng 1
        for (int i = 1; i < 500; i++) {
            RecommendProperties.Weights w = s1.get(i);
            double[] arr = {w.getTag(), w.getColor(), w.getCategory(), w.getStyle(), w.getText(), w.getCreator()};
            double sum = 0.0;
            for (double v : arr) {
                assertThat(v).isGreaterThanOrEqualTo(0.0);
                double times20 = v * 20.0;
                assertThat(Math.abs(times20 - Math.round(times20))).isLessThan(1e-9);
                sum += v;
            }
            assertThat(sum).isCloseTo(1.0, offset(1e-9));
        }

        // 2 lần seed 42 giống hệt
        for (int i = 0; i < 500; i++) {
            RecommendProperties.Weights wa = s1.get(i);
            RecommendProperties.Weights wb = s2.get(i);
            assertThat(wa.getTag()).isEqualTo(wb.getTag());
            assertThat(wa.getColor()).isEqualTo(wb.getColor());
            assertThat(wa.getCategory()).isEqualTo(wb.getCategory());
            assertThat(wa.getStyle()).isEqualTo(wb.getStyle());
            assertThat(wa.getText()).isEqualTo(wb.getText());
            assertThat(wa.getCreator()).isEqualTo(wb.getCreator());
        }

        // Seed 7 khác
        boolean anyDiff = false;
        for (int i = 1; i < 500; i++) {
            if (s1.get(i).getTag() != sDiff.get(i).getTag()) {
                anyDiff = true;
                break;
            }
        }
        assertThat(anyDiff).isTrue();
    }

    @Test
    void test_TC02_EvalVariantsProps() {
        RecommendProperties D = new RecommendProperties();

        RecommendProperties.Weights Tw = new RecommendProperties.Weights(0.30, 0.25, 0.15, 0.15, 0.10, 0.05);
        TuningResult T = TuningResult.builder()
                .weights(Tw)
                .halfLifeDays(14.0)
                .coldStartK(2.0)
                .mmrLambda(0.8)
                .build();

        RecommendProperties.Weights T3w = new RecommendProperties.Weights(1.0, 0.0, 0.0, 0.0, 0.0, 0.0);
        TuningResult T3 = TuningResult.builder()
                .weights(T3w)
                .halfLifeDays(30.0)
                .coldStartK(5.0)
                .mmrLambda(0.7)
                .build();

        // 1. cbf-tag: tag 1, còn lại 0; T3 halfLife, coldStartK, mmrLambda
        EvalVariants.VariantConfig vcTag = EvalVariants.props("cbf-tag", T, T3, D);
        assertThat(vcTag.props().normalizedWeights().getTag()).isCloseTo(1.0, offset(1e-4));
        assertThat(vcTag.props().getHalfLifeDays()).isEqualTo(30.0);
        assertThat(vcTag.props().getColdStartK()).isEqualTo(5.0);
        assertThat(vcTag.props().getMmrLambda()).isEqualTo(0.7);
        assertThat(vcTag.useDeclared()).isTrue();

        // 2. cbf-full: T
        EvalVariants.VariantConfig vcFull = EvalVariants.props("cbf-full", T, T3, D);
        assertThat(vcFull.props().getHalfLifeDays()).isEqualTo(14.0);
        assertThat(vcFull.props().getColdStartK()).isEqualTo(2.0);
        assertThat(vcFull.props().getMmrLambda()).isEqualTo(0.8);
        assertThat(vcFull.useDeclared()).isTrue();

        // 3. m-mau: bỏ color, chia lại theo tỉ lệ
        EvalVariants.VariantConfig vcMau = EvalVariants.props("m-mau", T, T3, D);
        RecommendProperties.Weights wMau = vcMau.props().normalizedWeights();
        assertThat(wMau.getTag()).isCloseTo(0.4000, offset(1e-4));
        assertThat(wMau.getColor()).isEqualTo(0.0);
        assertThat(wMau.getCategory()).isCloseTo(0.2000, offset(1e-4));
        assertThat(wMau.getStyle()).isCloseTo(0.2000, offset(1e-4));
        assertThat(wMau.getText()).isCloseTo(0.1333, offset(1e-4));
        assertThat(wMau.getCreator()).isCloseTo(0.0667, offset(1e-4));
        assertThat(vcMau.useDeclared()).isTrue();

        // 4. m-the: bỏ tag, chia lại theo tỉ lệ
        EvalVariants.VariantConfig vcThe = EvalVariants.props("m-the", T, T3, D);
        RecommendProperties.Weights wThe = vcThe.props().normalizedWeights();
        assertThat(wThe.getTag()).isEqualTo(0.0);
        assertThat(wThe.getColor()).isCloseTo(0.3571, offset(1e-4));
        assertThat(wThe.getCategory()).isCloseTo(0.2143, offset(1e-4));
        assertThat(wThe.getStyle()).isCloseTo(0.2143, offset(1e-4));
        assertThat(wThe.getText()).isCloseTo(0.1429, offset(1e-4));
        assertThat(wThe.getCreator()).isCloseTo(0.0714, offset(1e-4));

        // Trường hợp T chỉ có color: m-mau -> mỗi khối còn lại 0.2
        TuningResult TColorOnly = TuningResult.builder()
                .weights(new RecommendProperties.Weights(0.0, 1.0, 0.0, 0.0, 0.0, 0.0))
                .build();
        EvalVariants.VariantConfig vcColorOnly = EvalVariants.props("m-mau", TColorOnly, T3, D);
        RecommendProperties.Weights wColorOnly = vcColorOnly.props().normalizedWeights();
        assertThat(wColorOnly.getTag()).isCloseTo(0.2, offset(1e-4));
        assertThat(wColorOnly.getColor()).isEqualTo(0.0);
        assertThat(wColorOnly.getCategory()).isCloseTo(0.2, offset(1e-4));
        assertThat(wColorOnly.getStyle()).isCloseTo(0.2, offset(1e-4));
        assertThat(wColorOnly.getText()).isCloseTo(0.2, offset(1e-4));
        assertThat(wColorOnly.getCreator()).isCloseTo(0.2, offset(1e-4));

        // 5. m-giam: halfLife = 0
        EvalVariants.VariantConfig vcGiam = EvalVariants.props("m-giam", T, T3, D);
        assertThat(vcGiam.props().getHalfLifeDays()).isEqualTo(0.0);
        assertThat(vcGiam.props().getMmrLambda()).isEqualTo(0.8);
        assertThat(vcGiam.useDeclared()).isTrue();

        // 6. m-mmr: mmrLambda = 1.0
        EvalVariants.VariantConfig vcMmr = EvalVariants.props("m-mmr", T, T3, D);
        assertThat(vcMmr.props().getMmrLambda()).isEqualTo(1.0);
        assertThat(vcMmr.props().getHalfLifeDays()).isEqualTo(14.0);
        assertThat(vcMmr.useDeclared()).isTrue();

        // 7. m-kb: useDeclared = false
        EvalVariants.VariantConfig vcKb = EvalVariants.props("m-kb", T, T3, D);
        assertThat(vcKb.useDeclared()).isFalse();
        assertThat(vcKb.props().getMmrLambda()).isEqualTo(0.8);

        // 8. m-tron: 7 loại dương = 1.0, DISMISS = -1.0
        EvalVariants.VariantConfig vcTron = EvalVariants.props("m-tron", T, T3, D);
        var ew = vcTron.props().getEvent();
        assertThat(ew.getView()).isEqualTo(1.0);
        assertThat(ew.getPreview()).isEqualTo(1.0);
        assertThat(ew.getSearch()).isEqualTo(1.0);
        assertThat(ew.getFilterStyle()).isEqualTo(1.0);
        assertThat(ew.getFavorite()).isEqualTo(1.0);
        assertThat(ew.getDownload()).isEqualTo(1.0);
        assertThat(ew.getPurchase()).isEqualTo(1.0);
        assertThat(ew.getDismiss()).isEqualTo(-1.0);
        assertThat(vcTron.useDeclared()).isTrue();

        // 9. m-mac-dinh: đúng D
        EvalVariants.VariantConfig vcMacDinh = EvalVariants.props("m-mac-dinh", T, T3, D);
        assertThat(vcMacDinh.props().getHalfLifeDays()).isEqualTo(D.getHalfLifeDays());
        assertThat(vcMacDinh.props().getMmrLambda()).isEqualTo(D.getMmrLambda());
        assertThat(vcMacDinh.useDeclared()).isTrue();

        // Bean D gốc vẫn giữ nguyên
        assertThat(D.getWeights().getTag()).isEqualTo(0.30);
        assertThat(D.getMmrLambda()).isEqualTo(0.7);
    }

    @Test
    void test_TC03_FastRankerEqualsRealRecommender() {
        SplittableRandom rootRng = new SplittableRandom(7L);
        List<Lut> luts = CatalogGenerator.generate(80, rootRng.split());
        RecommendProperties baseProps = new RecommendProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, baseProps);
        SimDataset dataset = UserSimulator.simulate(luts, ix, 60, 7L, rootRng.split());
        ItemSimMatrix simMatrix = ItemSimMatrix.build(ix);

        List<EvalCase> validCases = TimeSplitter.split(dataset, ix, "valid", 30, true, 14);
        List<EvalCase> testCases = TimeSplitter.split(dataset, ix, "test", 30, true, 14);

        List<EvalCase> casesToTest = new ArrayList<>();
        casesToTest.addAll(validCases.subList(0, Math.min(30, validCases.size())));
        casesToTest.addAll(testCases.subList(0, Math.min(30, testCases.size())));

        RecommendProperties.Weights defW = baseProps.normalizedWeights();
        RecommendProperties.Weights tagOnlyW = new RecommendProperties.Weights(1.0, 0.0, 0.0, 0.0, 0.0, 0.0);
        List<RecommendProperties.Weights> sampled = WeightSampler.sample(defW, 7, new SplittableRandom(7L));

        List<RecommendProperties.Weights> weightsToTest = new ArrayList<>();
        weightsToTest.add(defW);
        weightsToTest.add(tagOnlyW);
        for (int i = 1; i < sampled.size(); i++) {
            weightsToTest.add(sampled.get(i));
        }

        double[] lambdas = {0.5, 1.0};
        double[][] halfLifeKGrid = {
                {30.0, 5.0},
                {0.0, 2.0}
        };

        for (double[] hlK : halfLifeKGrid) {
            double hl = hlK[0];
            double kVal = hlK[1];

            RecommendProperties props = CbfTagAlgorithm.copyProperties(baseProps);
            props.setHalfLifeDays(hl);
            props.setColdStartK(kVal);

            // Dựng UserBlockSims cho các ca
            List<UserBlockSims> userSimsList = new ArrayList<>(casesToTest.size());
            for (EvalCase c : casesToTest) {
                UserProfile profile = ProfileBuilder.build(ix, c.signals(), c.declaredSlugs(), c.t0(), props);
                userSimsList.add(UserBlockSims.build(c, profile));
            }

            for (RecommendProperties.Weights w : weightsToTest) {
                props.setWeights(w);

                for (double lam : lambdas) {
                    props.setMmrLambda(lam);

                    for (int cIdx = 0; cIdx < casesToTest.size(); cIdx++) {
                        EvalCase c = casesToTest.get(cIdx);
                        UserBlockSims u = userSimsList.get(cIdx);

                        List<Integer> fastRanked = FastCbfRanker.rank(u, simMatrix, w, lam, props.getCandidateTop(), 20);

                        UserProfile profile = ProfileBuilder.build(ix, c.signals(), c.declaredSlugs(), c.t0(), props);
                        List<RankedItem> realRanked = Recommender.recommend(profile, c.candidates(), c.downloadCounts30DaysBeforeT0(), 20, false, props);
                        List<Integer> realIds = realRanked.stream().map(RankedItem::id).toList();

                        assertThat(fastRanked)
                                .as("Mismatch at hl=%s, k=%s, lam=%s, user=%d", hl, kVal, lam, c.userId())
                                .isEqualTo(realIds);
                    }
                }
            }
        }
    }

    @Test
    void test_TC04_TunerSelectionRules() {
        // (1) Chọn trọng số: NDCG [0.05, 0.07, 0.07, 0.06] -> index 1
        double[] ndcgs = {0.05, 0.07, 0.07, 0.06};
        int bestIdx = 0;
        double bestVal = ndcgs[0];
        for (int i = 1; i < ndcgs.length; i++) {
            if (ndcgs[i] > bestVal + 1e-12) {
                bestVal = ndcgs[i];
                bestIdx = i;
            }
        }
        assertThat(bestIdx).isEqualTo(1);

        // (2) λ như §9.1 (c)
        // Trường hợp 1: 0.8
        record LamVal(double lam, double ndcg, double ild) {}
        List<LamVal> lams1 = List.of(
                new LamVal(0.5, 0.10, 0.80),
                new LamVal(0.6, 0.11, 0.78),
                new LamVal(0.7, 0.11, 0.76),
                new LamVal(0.8, 0.12, 0.73),
                new LamVal(0.9, 0.13, 0.70),
                new LamVal(1.0, 0.14, 0.60)
        );
        assertThat(pickLambda(lams1)).isEqualTo(0.8);

        // Trường hợp 2: Mọi NDCG bằng nhau -> chọn 0.7
        List<LamVal> lams2 = List.of(
                new LamVal(0.5, 0.10, 0.80),
                new LamVal(0.6, 0.10, 0.78),
                new LamVal(0.7, 0.10, 0.76),
                new LamVal(0.8, 0.10, 0.73),
                new LamVal(0.9, 0.10, 0.70),
                new LamVal(1.0, 0.10, 0.60)
        );
        assertThat(pickLambda(lams2)).isEqualTo(0.7);

        // Trường hợp 3: 0.6 và 0.8 cùng cao nhất (0.12) và đều đạt ngưỡng -> chọn 0.6
        List<LamVal> lams3 = List.of(
                new LamVal(0.5, 0.10, 0.80),
                new LamVal(0.6, 0.12, 0.78),
                new LamVal(0.7, 0.11, 0.76),
                new LamVal(0.8, 0.12, 0.73),
                new LamVal(0.9, 0.10, 0.70),
                new LamVal(1.0, 0.10, 0.60)
        );
        assertThat(pickLambda(lams3)).isEqualTo(0.6);

        // (3) Lưới chu kỳ bán rã x k
        // Trường hợp 1: (14, 2) và (30, 5) cùng cao nhất -> chọn (30, 5)
        Map<String, Double> grid1 = new LinkedHashMap<>();
        grid1.put("7,2", 0.05); grid1.put("7,5", 0.05); grid1.put("7,10", 0.05);
        grid1.put("14,2", 0.08); grid1.put("14,5", 0.05); grid1.put("14,10", 0.05);
        grid1.put("30,2", 0.05); grid1.put("30,5", 0.08); grid1.put("30,10", 0.05);
        grid1.put("60,2", 0.05); grid1.put("60,5", 0.05); grid1.put("60,10", 0.05);
        grid1.put("0,2", 0.05); grid1.put("0,5", 0.05); grid1.put("0,10", 0.05);
        assertThat(pickGrid(grid1)).isEqualTo("30,5");

        // Trường hợp 2: (14, 2) và (60, 10) cùng cao nhất -> chọn (14, 2)
        Map<String, Double> grid2 = new LinkedHashMap<>(grid1);
        grid2.put("30,5", 0.05);
        grid2.put("60,10", 0.08);
        assertThat(pickGrid(grid2)).isEqualTo("14,2");
    }

    private double pickLambda(List<? extends Record> lams) {
        double ildBase = 0.0;
        for (var r : lams) {
            double lam = ((Number) getField(r, "lam")).doubleValue();
            if (Math.abs(lam - 0.7) < 1e-9) {
                ildBase = ((Number) getField(r, "ild")).doubleValue();
            }
        }
        double threshold = 0.95 * ildBase - 1e-12;
        List<Object> qualified = new ArrayList<>();
        for (var r : lams) {
            double ild = ((Number) getField(r, "ild")).doubleValue();
            if (ild >= threshold) {
                qualified.add(r);
            }
        }

        qualified.sort((o1, o2) -> {
            double n1 = ((Number) getField(o1, "ndcg")).doubleValue();
            double n2 = ((Number) getField(o2, "ndcg")).doubleValue();
            if (Math.abs(n2 - n1) > 1e-12) {
                return Double.compare(n2, n1);
            }
            double l1 = ((Number) getField(o1, "lam")).doubleValue();
            double l2 = ((Number) getField(o2, "lam")).doubleValue();
            double dist1 = Math.abs(l1 - 0.7);
            double dist2 = Math.abs(l2 - 0.7);
            if (Math.abs(dist1 - dist2) > 1e-12) {
                return Double.compare(dist1, dist2);
            }
            return Double.compare(l1, l2);
        });

        return ((Number) getField(qualified.get(0), "lam")).doubleValue();
    }

    private String pickGrid(Map<String, Double> grid) {
        double maxNdcg = Collections.max(grid.values());
        List<String> topGroup = new ArrayList<>();
        for (Map.Entry<String, Double> e : grid.entrySet()) {
            if (maxNdcg - e.getValue() < 1e-12) {
                topGroup.add(e.getKey());
            }
        }
        if (topGroup.contains("30,5")) {
            return "30,5";
        }
        return topGroup.get(0);
    }

    private Object getField(Object obj, String field) {
        try {
            var m = obj.getClass().getMethod(field);
            return m.invoke(obj);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @Test
    void test_TC05_TunerSmallRealRun() {
        SplittableRandom rootRng = new SplittableRandom(7L);
        List<Lut> luts = CatalogGenerator.generate(80, rootRng.split());
        RecommendProperties defaultProps = new RecommendProperties();
        LutVectorIndex ix = LutVectorIndex.build(luts, defaultProps);
        SimDataset dataset = UserSimulator.simulate(luts, ix, 60, 7L, rootRng.split());
        ItemSimMatrix simMatrix = ItemSimMatrix.build(ix);

        List<EvalCase> validCases = TimeSplitter.split(dataset, ix, "valid", 30, true, 14);

        TuningResult m1 = Tuner.tuneM(validCases, ix, simMatrix, defaultProps, new SplittableRandom(42L), 30);
        TuningResult m2 = Tuner.tuneM(validCases, ix, simMatrix, defaultProps, new SplittableRandom(42L), 30);

        // Hai lần giống hệt
        assertThat(m1.getValidNdcgFinal()).isEqualTo(m2.getValidNdcgFinal());
        assertThat(m1.getMmrLambda()).isEqualTo(m2.getMmrLambda());
        assertThat(m1.getHalfLifeDays()).isEqualTo(m2.getHalfLifeDays());
        assertThat(m1.getColdStartK()).isEqualTo(m2.getColdStartK());

        // M: weightTrials 30, bảng trọng số, lambda, lưới
        assertThat(m1.getWeightTrials()).isEqualTo(30);
        assertThat(m1.getLambdaEntries()).hasSize(6);
        assertThat(m1.getGridEntries()).hasSize(5);

        // validNdcgDefault <= validNdcgWeights <= validNdcgLambda <= validNdcgFinal
        assertThat(m1.getValidNdcgDefault()).isLessThanOrEqualTo(m1.getValidNdcgWeights());
        assertThat(m1.getValidNdcgWeights()).isLessThanOrEqualTo(m1.getValidNdcgLambda());
        assertThat(m1.getValidNdcgLambda()).isLessThanOrEqualTo(m1.getValidNdcgFinal());

        assertThat(m1.getMmrLambda()).isIn(0.5, 0.6, 0.7, 0.8, 0.9, 1.0);
        assertThat(m1.getHalfLifeDays()).isIn(7.0, 14.0, 30.0, 60.0, 0.0);
        assertThat(m1.getColdStartK()).isIn(2.0, 5.0, 10.0);
        assertThat(m1.getValidUserCount()).isEqualTo(validCases.size());

        // B3
        TuningResult b3 = Tuner.tuneB3(validCases, ix, simMatrix, defaultProps);
        assertThat(b3.getWeightTrials()).isEqualTo(0);
        assertThat(b3.getWeights().getTag()).isEqualTo(1.0);
        assertThat(b3.getWeights().getColor()).isEqualTo(0.0);
        assertThat(b3.getValidNdcgWeights()).isEqualTo(b3.getValidNdcgDefault());
        assertThat(b3.getValidUserCount()).isEqualTo(validCases.size());

        // Bean không đổi
        assertThat(defaultProps.getWeights().getTag()).isEqualTo(0.30);
        assertThat(defaultProps.getMmrLambda()).isEqualTo(0.7);
    }

    @Test
    void test_TC06_TimeSplitterExcludeSeenAndNewLut() {
        LocalDateTime base = LocalDateTime.of(2026, 3, 1, 0, 0);

        Lut lutX = makeLut(1, "x", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutY = makeLut(2, "y", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutP = makeLut(3, "p", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutQ = makeLut(4, "q", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutW = makeLut(5, "w", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutV = makeLut(6, "v", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutM = makeLut(7, "m", LocalDateTime.of(2026, 1, 1, 0, 0));
        Lut lutN = makeLut(8, "n", LocalDateTime.of(2026, 5, 1, 0, 0)); // sau t9
        Lut lutR = makeLut(9, "r", LocalDateTime.of(2026, 2, 27, 0, 0)); // xuất bản 2026-02-27

        List<Lut> luts = List.of(lutX, lutY, lutP, lutQ, lutW, lutV, lutM, lutN, lutR);
        LutVectorIndex ix = LutVectorIndex.build(luts, new RecommendProperties());

        List<SimEvent> events = new ArrayList<>();
        events.add(new SimEvent(1, "VIEW", 1, base.plusDays(0), 0));     // X
        events.add(new SimEvent(1, "PREVIEW", 1, base.plusDays(1), 1));  // X
        events.add(new SimEvent(1, "VIEW", 2, base.plusDays(2), 2));     // Y
        events.add(new SimEvent(1, "VIEW", 2, base.plusDays(3), 3));     // Y
        events.add(new SimEvent(1, "VIEW", 3, base.plusDays(4), 4));     // P
        events.add(new SimEvent(1, "VIEW", 4, base.plusDays(5), 5));     // Q
        events.add(new SimEvent(1, "DISMISS", 5, base.plusDays(6), 6));  // W
        events.add(new SimEvent(1, "VIEW", 6, base.plusDays(7), 7));     // V
        events.add(new SimEvent(1, "DOWNLOAD", 7, base.plusDays(8), 8)); // M (t0 = base.plusDays(8) = 2026-03-09)
        events.add(new SimEvent(1, "FAVORITE", 8, base.plusDays(9), 9)); // N

        List<SimUser> users = List.of(new SimUser(1, List.of("am-ap"), List.of()));
        SimDataset dataset = new SimDataset(luts, users, events);

        // 1. excludeSeen = true, newLutDays = 14
        List<EvalCase> cTrue14 = TimeSplitter.split(dataset, ix, "test", 30, true, 14);
        assertThat(cTrue14).hasSize(1);
        EvalCase case1 = cTrue14.get(0);
        List<Integer> candTrueIds = case1.candidates().stream().map(ItemVector::id).toList();
        // Không có X(1), Y(2), P(3), Q(4), V(6), N(8)
        assertThat(candTrueIds).doesNotContain(1, 2, 3, 4, 6, 8);
        // Có M(7), W(5), R(9)
        assertThat(candTrueIds).contains(7, 5, 9);
        // newLutIds: 14 ngày trước 2026-03-09 là 2026-02-23 -> R (2026-02-27) ∈ newLutIds
        assertThat(case1.newLutIds()).containsExactly(9);

        // 2. excludeSeen = true, newLutDays = 7
        List<EvalCase> cTrue7 = TimeSplitter.split(dataset, ix, "test", 30, true, 7);
        assertThat(cTrue7.get(0).newLutIds()).isEmpty(); // 7 ngày trước 2026-03-09 là 2026-03-02 -> R không nằm trong khoảng

        // 3. excludeSeen = false, newLutDays = 14
        List<EvalCase> cFalse14 = TimeSplitter.split(dataset, ix, "test", 30, false, 14);
        List<Integer> candFalseIds = cFalse14.get(0).candidates().stream().map(ItemVector::id).toList();
        // Có X, Y, P, Q, W, V, M, R (N không có vì xuất bản sau t0)
        assertThat(candFalseIds).contains(1, 2, 3, 4, 5, 6, 7, 9);
        assertThat(candFalseIds).doesNotContain(8);
    }

    @Test
    void test_TC07_TimeSplitterColdUser() {
        LocalDateTime t1 = LocalDateTime.of(2026, 3, 1, 0, 0);

        List<Lut> luts = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            luts.add(makeLut(i, "lut-" + i, LocalDateTime.of(2026, 1, 1, 0, 0)));
        }
        LutVectorIndex ix = LutVectorIndex.build(luts, new RecommendProperties());

        // A (khai báo "am-ap")
        List<SimEvent> eventsA = List.of(
                new SimEvent(1, "VIEW", 1, t1, 0),
                new SimEvent(1, "PREVIEW", 1, t1.plusDays(1), 1),
                new SimEvent(1, "DOWNLOAD", 1, t1.plusDays(2), 2),
                new SimEvent(1, "VIEW", 2, t1.plusDays(3), 3),
                new SimEvent(1, "VIEW", 3, t1.plusDays(4), 4),
                new SimEvent(1, "VIEW", 4, t1.plusDays(5), 5),
                new SimEvent(1, "PREVIEW", 4, t1.plusDays(6), 6),
                new SimEvent(1, "FAVORITE", 4, t1.plusDays(7), 7)
        );

        // B (khai báo "lanh"): e0..e2 trên 5, e3..e7 VIEW 6..10
        List<SimEvent> eventsB = List.of(
                new SimEvent(2, "VIEW", 5, t1, 0),
                new SimEvent(2, "PREVIEW", 5, t1.plusDays(1), 1),
                new SimEvent(2, "FAVORITE", 5, t1.plusDays(2), 2),
                new SimEvent(2, "VIEW", 6, t1.plusDays(3), 3),
                new SimEvent(2, "VIEW", 7, t1.plusDays(4), 4),
                new SimEvent(2, "VIEW", 8, t1.plusDays(5), 5),
                new SimEvent(2, "VIEW", 9, t1.plusDays(6), 6),
                new SimEvent(2, "VIEW", 10, t1.plusDays(7), 7)
        );

        // C (không khai báo): sự kiện như A
        List<SimEvent> eventsC = new ArrayList<>();
        for (SimEvent ev : eventsA) {
            eventsC.add(new SimEvent(3, ev.type(), ev.lutId(), ev.time(), ev.order()));
        }

        List<SimEvent> allEvents = new ArrayList<>();
        allEvents.addAll(eventsA);
        allEvents.addAll(eventsB);
        allEvents.addAll(eventsC);

        List<SimUser> users = List.of(
                new SimUser(1, List.of("am-ap"), List.of("am-ap")),
                new SimUser(2, List.of("lanh"), List.of("lanh")),
                new SimUser(3, List.of("am-ap"), List.of())
        );

        SimDataset dataset = new SimDataset(luts, users, allEvents);

        // 1. excludeSeen = true
        var resTrue = TimeSplitter.coldUser(dataset, ix, List.of(0, 1, 3, 5), 30, true, 14);
        assertThat(resTrue).containsOnlyKeys(0, 1, 3, 5);

        // B và C bị loại, mỗi n đúng 1 ca (user A)
        for (int n : List.of(0, 1, 3, 5)) {
            List<EvalCase> cases = resTrue.get(n);
            assertThat(cases).hasSize(1);
            assertThat(cases.get(0).userId()).isEqualTo(1);
        }

        // n = 0
        EvalCase c0 = resTrue.get(0).get(0);
        assertThat(c0.t0()).isEqualTo(t1);
        assertThat(c0.relevantIds()).containsExactlyInAnyOrder(1, 4);
        assertThat(c0.signals()).isEmpty();
        assertThat(c0.candidates().stream().map(ItemVector::id).toList()).contains(1);

        // n = 1
        EvalCase c1 = resTrue.get(1).get(0);
        assertThat(c1.t0()).isEqualTo(t1.plusDays(1));
        assertThat(c1.relevantIds()).containsExactly(4);
        assertThat(c1.candidates().stream().map(ItemVector::id).toList()).doesNotContain(1);
        assertThat(c1.signals()).hasSize(1);
        assertThat(c1.signals().get(0).getType()).isEqualTo("VIEW");
        assertThat(c1.signals().get(0).getLutId()).isEqualTo(1);

        // n = 3
        EvalCase c3 = resTrue.get(3).get(0);
        assertThat(c3.t0()).isEqualTo(t1.plusDays(3));
        assertThat(c3.relevantIds()).containsExactly(4);
        assertThat(c3.candidates().stream().map(ItemVector::id).toList()).doesNotContain(1);
        assertThat(c3.signals()).hasSize(3);

        // n = 5
        EvalCase c5 = resTrue.get(5).get(0);
        assertThat(c5.t0()).isEqualTo(t1.plusDays(5));
        assertThat(c5.relevantIds()).containsExactly(4);
        List<Integer> c5CandIds = c5.candidates().stream().map(ItemVector::id).toList();
        assertThat(c5CandIds).doesNotContain(1, 2, 3);

        // 2. excludeSeen = false tại n = 5
        var resFalse = TimeSplitter.coldUser(dataset, ix, List.of(5), 30, false, 14);
        List<Integer> c5FalseCandIds = resFalse.get(5).get(0).candidates().stream().map(ItemVector::id).toList();
        assertThat(c5FalseCandIds).contains(1, 2, 3);
    }

    @Test
    void test_TC08_EvalMetricsNewLut() {
        // u1: L = [1, 2, 3, 4, 5], newLutIds = {3, 6}, R = {2, 6}, R_new = {6}
        List<Integer> l1 = List.of(1, 2, 3, 4, 5);
        Set<Integer> newIds1 = Set.of(3, 6);
        Set<Integer> relNew1 = Set.of(6);

        // u2: L = [6, 7, 8, 9, 10], newLutIds = {6, 7}, R = {6}, R_new = {6}
        List<Integer> l2 = List.of(6, 7, 8, 9, 10);
        Set<Integer> newIds2 = Set.of(6, 7);
        Set<Integer> relNew2 = Set.of(6);

        // u3: L = [1, 2, 3, 4, 5], newLutIds = ∅, R = {1}, R_new = ∅
        List<Integer> l3 = List.of(1, 2, 3, 4, 5);
        Set<Integer> newIds3 = Set.of();
        Set<Integer> relNew3 = Set.of();

        // K = 5
        double hit1_k5 = EvalMetrics.newLutHit(l1, newIds1, 5); // 1
        double hit2_k5 = EvalMetrics.newLutHit(l2, newIds2, 5); // 1
        double hit3_k5 = EvalMetrics.newLutHit(l3, newIds3, 5); // 0
        double avgHit_k5 = (hit1_k5 + hit2_k5 + hit3_k5) / 3.0;
        assertThat(avgHit_k5).isCloseTo(0.6667, offset(1e-4));

        double rec1_k5 = EvalMetrics.newLutRecall(l1, relNew1, 5); // 0
        double rec2_k5 = EvalMetrics.newLutRecall(l2, relNew2, 5); // 1
        double avgRec_k5 = (rec1_k5 + rec2_k5) / 2.0;
        assertThat(avgRec_k5).isCloseTo(0.5000, offset(1e-4));

        // K = 2
        double hit1_k2 = EvalMetrics.newLutHit(l1, newIds1, 2); // 0
        double hit2_k2 = EvalMetrics.newLutHit(l2, newIds2, 2); // 1
        double hit3_k2 = EvalMetrics.newLutHit(l3, newIds3, 2); // 0
        double avgHit_k2 = (hit1_k2 + hit2_k2 + hit3_k2) / 3.0;
        assertThat(avgHit_k2).isCloseTo(0.3333, offset(1e-4));

        double rec1_k2 = EvalMetrics.newLutRecall(l1, relNew1, 2); // 0
        double rec2_k2 = EvalMetrics.newLutRecall(l2, relNew2, 2); // 1
        double avgRec_k2 = (rec1_k2 + rec2_k2) / 2.0;
        assertThat(avgRec_k2).isCloseTo(0.5000, offset(1e-4));

        // Biên: không người nào có R_new -> newLutRecall = 0.0
        assertThat(EvalMetrics.newLutRecall(l3, Set.of(), 5)).isEqualTo(0.0);
    }

    @Test
    void test_TC09_EvalRunnerSmall() {
        EvalProperties p = new EvalProperties();
        p.setLuts(80);
        p.setUsers(60);
        p.setSeeds(List.of(7L));
        p.setTuneTrials(30);

        RecommendProperties rp = new RecommendProperties();
        EvalRunner runner = new EvalRunner(rp);

        var res1 = runner.runWithReport(7L, p, "20261112-000001");
        var res2 = runner.runWithReport(7L, p, "20261112-000002");

        List<RecEvalRun> runs1 = res1.runs();
        List<RecEvalRun> runs2 = res2.runs();

        // 12 dòng standard + 16 dòng cold-user = 28 dòng
        assertThat(runs1).hasSize(28);
        assertThat(runs2).hasSize(28);

        // Kiểm tra thứ tự và scenario 12 dòng đầu
        List<String> expectedAlgos = List.of(
                "random", "popular", "popular-dd", "cbf-tag", "cbf-full",
                "m-mau", "m-the", "m-giam", "m-mmr", "m-kb", "m-tron", "m-mac-dinh"
        );
        for (int i = 0; i < 12; i++) {
            RecEvalRun r1 = runs1.get(i);
            RecEvalRun r2 = runs2.get(i);
            assertThat(r1.getAlgorithm()).isEqualTo(expectedAlgos.get(i));
            assertThat(r1.getScenario()).isEqualTo("standard");
            assertThat(r1.getUserCount()).isEqualTo(r2.getUserCount());

            // tuned flag
            if ("m-mac-dinh".equals(r1.getAlgorithm())) {
                assertThat(r1.getParams().get("tuned")).isEqualTo(false);
            } else if (r1.getAlgorithm().startsWith("cbf-") || r1.getAlgorithm().startsWith("m-")) {
                assertThat(r1.getParams().get("tuned")).isEqualTo(true);
            }

            // tuning chỉ ở cbf-tag và cbf-full
            if ("cbf-tag".equals(r1.getAlgorithm()) || "cbf-full".equals(r1.getAlgorithm())) {
                assertThat(r1.getParams()).containsKey("tuning");
            } else {
                assertThat(r1.getParams()).doesNotContainKey("tuning");
            }

            // Metrics đủ 10 trường
            for (String k : List.of("5", "10", "20")) {
                Map<String, Double> m = r1.getMetrics().get(k);
                assertThat(m).containsKeys(
                        "precision", "recall", "ndcg", "hitRate", "ild",
                        "styles", "coverage", "novelty", "newLutHit", "newLutRecall"
                );
                assertThat(m.get("newLutHit")).isBetween(0.0, 1.0);
                assertThat(m.get("newLutRecall")).isBetween(0.0, 1.0);
            }
        }

        // 16 dòng cold-user
        int coldUserCount = runs1.get(12).getUserCount();
        assertThat(coldUserCount).isGreaterThan(0);
        for (int i = 12; i < 28; i++) {
            RecEvalRun r = runs1.get(i);
            assertThat(r.getScenario()).startsWith("cold-user-");
            assertThat(r.getUserCount()).isEqualTo(coldUserCount);
            assertThat(r.getParams()).containsKey("historyEvents");
        }

        // Chạy với tune=false
        EvalProperties pNoTune = new EvalProperties();
        pNoTune.setLuts(80);
        pNoTune.setUsers(60);
        pNoTune.setSeeds(List.of(7L));
        pNoTune.setTune(false);

        var resNoTune = runner.runWithReport(7L, pNoTune, "20261112-000003");
        List<RecEvalRun> runsNoTune = resNoTune.runs();
        assertThat(runsNoTune).hasSize(28);

        RecEvalRun cbfFullNoTune = runsNoTune.stream()
                .filter(r -> "cbf-full".equals(r.getAlgorithm()) && "standard".equals(r.getScenario()))
                .findFirst().orElseThrow();
        RecEvalRun mMacDinhNoTune = runsNoTune.stream()
                .filter(r -> "m-mac-dinh".equals(r.getAlgorithm()) && "standard".equals(r.getScenario()))
                .findFirst().orElseThrow();

        assertThat(cbfFullNoTune.getParams()).doesNotContainKey("tuning");
        assertThat(cbfFullNoTune.getParams().get("tuned")).isEqualTo(false);
        assertThat(cbfFullNoTune.getMetrics()).isEqualTo(mMacDinhNoTune.getMetrics());
    }

    @Test
    void test_TC10_EvalPropertiesValidateNewKeys() {
        EvalProperties p = new EvalProperties();
        assertThat(p.validate()).isEmpty();

        // tune-trials
        p.setTuneTrials(0);
        assertThat(p.validate()).contains("eval.tune-trials");
        p.setTuneTrials(5001);
        assertThat(p.validate()).contains("eval.tune-trials");
        p.setTuneTrials(500);

        // new-lut-days
        p.setNewLutDays(0);
        assertThat(p.validate()).contains("eval.new-lut-days");
        p.setNewLutDays(61);
        assertThat(p.validate()).contains("eval.new-lut-days");
        p.setNewLutDays(14);

        // scenarios
        p.setScenarios(List.of());
        assertThat(p.validate()).contains("eval.scenarios");
        p.setScenarios(List.of("xyz"));
        assertThat(p.validate()).contains("eval.scenarios");
        p.setScenarios(List.of("standard", "cold-user"));

        // cold-user-events
        p.setColdUserEvents(List.of(-1));
        assertThat(p.validate()).contains("eval.cold-user-events");
        p.setColdUserEvents(List.of(11));
        assertThat(p.validate()).contains("eval.cold-user-events");
        p.setColdUserEvents(List.of(3, 3));
        assertThat(p.validate()).contains("eval.cold-user-events");
        p.setColdUserEvents(List.of(0, 1, 3, 5));

        // algorithms hợp lệ với các mã mới
        p.setAlgorithms(List.of("m-mau", "cbf-full"));
        assertThat(p.validate()).isEmpty();
    }

    @Test
    void test_TC11_RecEvalRunService_ScenarioFilter() {
        RecEvalRunRepository repository = mock(RecEvalRunRepository.class);
        QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
        RecEvalRunService service = new RecEvalRunService(repository, queryExecutor);

        when(repository.list(any(), any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any(), any())).thenReturn(0L);

        // 1. " cold-user-3 " -> "cold-user-3"
        service.list(null, " cold-user-3 ", null, 1, 20);
        verify(repository).list(isNull(), eq("cold-user-3"), isNull(), any());

        // 2. "   " -> null
        reset(repository);
        when(repository.list(any(), any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any(), any())).thenReturn(0L);
        service.list(null, "   ", null, 1, 20);
        verify(repository).list(isNull(), isNull(), isNull(), any());

        // 3. null -> null
        reset(repository);
        when(repository.list(any(), any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any(), any())).thenReturn(0L);
        service.list(null, null, null, 1, 20);
        verify(repository).list(isNull(), isNull(), isNull(), any());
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
