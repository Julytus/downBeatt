package vn.aeoc.business.recommend;

import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.eval.sim.CatalogGenerator;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.ProfileBuilder;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.business.recommend.rank.Recommender;
import vn.aeoc.business.recommend.service.SimilarityService;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Đo phần tính toán của hệ gợi ý (không gồm CSDL, HTTP). Tên không kết thúc bằng Test nên không chạy theo bộ test:
 *   mvn -pl business -am test -Dtest=RecommendBenchmark -Dsurefire.failIfNoSpecifiedTests=false
 */
class RecommendBenchmark {

    private static final int BUILD_RUNS = 20;
    private static final int RANK_RUNS = 500;

    @Test
    void measure() {
        RecommendProperties props = new RecommendProperties();
        SimilarityService similarity = new SimilarityService();
        System.out.println("BENCH n,phep_do,p50_ms,p95_ms,max_ms");
        for (int n : new int[]{100, 36, 300, 1000}) { // 100 chạy trước để làm nóng JVM, bỏ kết quả
            List<Lut> luts = CatalogGenerator.generate(n, new SplittableRandom(42));
            LutVectorIndex ix = LutVectorIndex.build(luts, props);
            double[] build = new double[BUILD_RUNS];
            double[] matrix = new double[BUILD_RUNS];
            for (int i = -5; i < BUILD_RUNS; i++) {
                long a = System.nanoTime();
                LutVectorIndex x = LutVectorIndex.build(luts, props);
                long b = System.nanoTime();
                similarity.topSimilar(x);
                long c = System.nanoTime();
                if (i >= 0) {
                    build[i] = (b - a) / 1e6;
                    matrix[i] = (c - b) / 1e6;
                }
            }

            LocalDateTime now = LocalDateTime.of(2026, 12, 1, 0, 0);
            Random rnd = new Random(1);
            double[] profile = new double[RANK_RUNS];
            double[] rank = new double[RANK_RUNS];
            for (int i = -200; i < RANK_RUNS; i++) {
                List<UserSignal> signals = new ArrayList<>();
                for (int s = 0; s < 40; s++) {
                    signals.add(new UserSignal("VIEW", 1 + rnd.nextInt(n), null, null, 1, now.minusDays(rnd.nextInt(90))));
                }
                long a = System.nanoTime();
                UserProfile p = ProfileBuilder.build(ix, signals, List.of("am-ap"), now, props);
                long b = System.nanoTime();
                Recommender.recommend(p, ix.items(), Map.of(), 12, true, props);
                long c = System.nanoTime();
                if (i >= 0) {
                    profile[i] = (b - a) / 1e6;
                    rank[i] = (c - b) / 1e6;
                }
            }
            if (n == 100) continue;
            print(n, "dung_vector", build);
            print(n, "ma_tran_tuong_dong", matrix);
            print(n, "dung_ho_so_40_tin_hieu", profile);
            print(n, "xep_hang_va_MMR", rank);
            System.out.printf(Locale.ROOT, "BENCH %d,bo_nho_chi_muc_MB,%.2f%n", n, retainedMb(luts, props));
            System.out.printf(Locale.ROOT, "BENCH %d,ma_tran_double_MB,%.2f%n", n, 8.0 * n * n / 1048576);
        }
    }

    private static double retainedMb(List<Lut> luts, RecommendProperties props) {
        long before = usedAfterGc();
        LutVectorIndex[] keep = new LutVectorIndex[10];
        for (int i = 0; i < keep.length; i++) keep[i] = LutVectorIndex.build(luts, props);
        long after = usedAfterGc();
        if (keep[9].size() == 0) throw new IllegalStateException();
        return (after - before) / 1048576.0 / keep.length;
    }

    private static long usedAfterGc() {
        for (int i = 0; i < 4; i++) System.gc();
        Runtime r = Runtime.getRuntime();
        return r.totalMemory() - r.freeMemory();
    }

    private static void print(int n, String what, double[] v) {
        double[] s = v.clone();
        Arrays.sort(s);
        System.out.printf(Locale.ROOT, "BENCH %d,%s,%.3f,%.3f,%.3f%n", n, what,
                s[(int) Math.ceil(0.5 * s.length) - 1], s[(int) Math.ceil(0.95 * s.length) - 1], s[s.length - 1]);
    }
}
