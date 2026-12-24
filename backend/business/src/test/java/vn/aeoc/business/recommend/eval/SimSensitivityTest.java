package vn.aeoc.business.recommend.eval;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.eval.sim.CatalogGenerator;
import vn.aeoc.business.recommend.eval.sim.SimDataset;
import vn.aeoc.business.recommend.eval.sim.SimEvent;
import vn.aeoc.business.recommend.eval.sim.UserSimulator;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.util.List;
import java.util.SplittableRandom;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

class SimSensitivityTest {

    private final List<Lut> luts = CatalogGenerator.generate(120, new SplittableRandom(1));
    private final LutVectorIndex ix = LutVectorIndex.build(luts, new RecommendProperties());

    private SimDataset sim(int shown, double weight) {
        return UserSimulator.simulate(luts, ix, 150, 42L, new SplittableRandom(42), shown, weight);
    }

    /** Tỉ lệ lượt tải rơi vào 10 LUT được tải nhiều nhất. */
    private static double top10Share(SimDataset d) {
        List<Long> counts = d.events().stream().filter(e -> "DOWNLOAD".equals(e.type()))
                .collect(Collectors.groupingBy(SimEvent::lutId, Collectors.counting()))
                .values().stream().sorted((a, b) -> Long.compare(b, a)).toList();
        double total = counts.stream().mapToLong(Long::longValue).sum();
        return counts.stream().limit(10).mapToLong(Long::longValue).sum() / total;
    }

    @Test
    @DisplayName("Giá trị mặc định sinh đúng dữ liệu như trước khi có tham số")
    void defaultsKeepOldDataset() {
        SimDataset old = UserSimulator.simulate(luts, ix, 150, 42L, new SplittableRandom(42));
        assertThat(sim(12, 1.0).events()).isEqualTo(old.events());
    }

    @Test
    @DisplayName("Giảm phơi bày LUT phổ biến và tắt chạy theo số đông làm lượt tải bớt dồn")
    void lessExposureLessConcentration() {
        assertThat(top10Share(sim(0, 0.0))).isLessThan(top10Share(sim(12, 1.0)));
    }

    @Test
    @DisplayName("Tham số ngoài miền bị từ chối")
    void validation() {
        EvalProperties p = new EvalProperties();
        assertThat(p.validate()).isEmpty();
        p.setSimPopularShown(25);
        assertThat(p.validate()).contains("eval.sim-popular-shown");
        p.setSimPopularShown(0);
        p.setSimPopularityWeight(-1);
        assertThat(p.validate()).contains("eval.sim-popularity-weight");
    }
}
