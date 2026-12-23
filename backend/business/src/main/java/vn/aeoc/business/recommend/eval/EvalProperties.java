package vn.aeoc.business.recommend.eval;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import vn.aeoc.business.recommend.eval.sim.UserSimulator;

import java.util.*;

@Data
@Component
@ConfigurationProperties(prefix = "eval")
public class EvalProperties {

    public static final List<String> ALGORITHM_ORDER = List.of(
            "random", "popular", "popular-dd", "cbf-tag", "cbf-full",
            "m-mau", "m-the", "m-giam", "m-mmr", "m-kb", "m-tron", "m-mac-dinh"
    );

    public static final Set<String> ALLOWED_ALGORITHMS = new LinkedHashSet<>(ALGORITHM_ORDER);

    public static final Set<String> ALLOWED_SCENARIOS = Set.of("standard", "cold-user");

    private List<Long> seeds = new ArrayList<>(List.of(42L, 7L, 123L, 2026L, 4242L));
    private int luts = 300;
    private int users = 500;
    private List<Integer> kValues = new ArrayList<>(List.of(5, 10, 20));
    private List<String> algorithms = new ArrayList<>(ALGORITHM_ORDER);
    private int randomRepeats = 20;
    private String phase = "test";
    private String dataset = "D1-sim";
    private boolean tune = true;
    private int tuneTrials = 500;
    private boolean excludeSeen = true;
    private int newLutDays = 14;
    private List<String> scenarios = new ArrayList<>(List.of("standard", "cold-user"));
    private List<Integer> coldUserEvents = new ArrayList<>(List.of(0, 1, 3, 5));
    private int bootstrap = 1000;
    private double alpha = 0.05;
    /** Trong 24 LUT hiện ra mỗi phiên mô phỏng, số LUT lấy từ danh sách phổ biến (còn lại ngẫu nhiên). */
    private int simPopularShown = UserSimulator.DEFAULT_POPULAR_SHOWN;
    /** Hệ số nhân mức chạy theo số đông của người dùng mô phỏng; 0 là tắt hẳn. */
    private double simPopularityWeight = 1.0;
    /** false: chỉ in và xuất tệp, không ghi rec_eval_run / rec_eval_test. */
    private boolean save = true;
    /** Thư mục xuất CSV (chỉ số từng lần chạy, NDCG từng người); trống là không xuất. */
    private String exportDir = "";

    public Optional<String> validate() {
        if (seeds == null || seeds.isEmpty()) {
            return Optional.of("eval.seeds");
        }
        if (bootstrap < 100 || bootstrap > 10000) {
            return Optional.of("eval.bootstrap");
        }
        if (Double.isNaN(alpha) || alpha < 0.001 || alpha > 0.2) {
            return Optional.of("eval.alpha");
        }
        if (simPopularShown < 0 || simPopularShown > UserSimulator.SHOWN_PER_SESSION) {
            return Optional.of("eval.sim-popular-shown");
        }
        if (Double.isNaN(simPopularityWeight) || simPopularityWeight < 0 || simPopularityWeight > 5) {
            return Optional.of("eval.sim-popularity-weight");
        }
        if (luts < 40 || luts > 2000) {
            return Optional.of("eval.luts");
        }
        if (users < 20 || users > 5000) {
            return Optional.of("eval.users");
        }
        if (kValues == null || kValues.isEmpty()) {
            return Optional.of("eval.k-values");
        }
        for (Integer k : kValues) {
            if (k == null || k < 1 || k > 50) {
                return Optional.of("eval.k-values");
            }
        }
        if (new HashSet<>(kValues).size() != kValues.size()) {
            return Optional.of("eval.k-values");
        }
        if (algorithms == null || algorithms.isEmpty()) {
            return Optional.of("eval.algorithms");
        }
        for (String algo : algorithms) {
            if (algo == null || !ALLOWED_ALGORITHMS.contains(algo.trim())) {
                return Optional.of("eval.algorithms");
            }
        }
        if (randomRepeats < 1 || randomRepeats > 100) {
            return Optional.of("eval.random-repeats");
        }
        if (phase == null || (!"test".equals(phase.trim()) && !"valid".equals(phase.trim()))) {
            return Optional.of("eval.phase");
        }
        if (dataset == null || !"D1-sim".equals(dataset.trim())) {
            return Optional.of("eval.dataset");
        }
        if (tuneTrials < 1 || tuneTrials > 5000) {
            return Optional.of("eval.tune-trials");
        }
        if (newLutDays < 1 || newLutDays > 60) {
            return Optional.of("eval.new-lut-days");
        }
        if (scenarios == null || scenarios.isEmpty()) {
            return Optional.of("eval.scenarios");
        }
        for (String sc : scenarios) {
            if (sc == null || !ALLOWED_SCENARIOS.contains(sc.trim())) {
                return Optional.of("eval.scenarios");
            }
        }
        if (coldUserEvents == null || coldUserEvents.isEmpty()) {
            return Optional.of("eval.cold-user-events");
        }
        for (Integer ev : coldUserEvents) {
            if (ev == null || ev < 0 || ev > 10) {
                return Optional.of("eval.cold-user-events");
            }
        }
        if (new HashSet<>(coldUserEvents).size() != coldUserEvents.size()) {
            return Optional.of("eval.cold-user-events");
        }
        return Optional.empty();
    }
}
