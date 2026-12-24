package vn.aeoc.business.recommend.eval.stats;

import vn.aeoc.entity.data.mysql.recommend.RecEvalRun;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/** Xuất số liệu thô của một lô đánh giá ra CSV để phân tích ngoài (chênh lệch theo hạt giống, độ nhạy). */
public final class EvalCsvExporter {

    private EvalCsvExporter() {}

    public static void write(Path dir, List<RecEvalRun> runs, List<SeedPerUser> perUsers) throws IOException {
        Files.createDirectories(dir);

        StringBuilder metrics = new StringBuilder("seed,scenario,algorithm,k,metric,value\n");
        for (RecEvalRun r : runs) {
            r.getMetrics().forEach((k, byName) -> byName.forEach((name, value) ->
                    metrics.append(r.getParams().get("seed")).append(',').append(r.getScenario()).append(',')
                            .append(r.getAlgorithm()).append(',').append(k).append(',')
                            .append(name).append(',').append(value).append('\n')));
        }
        Files.writeString(dir.resolve("metrics.csv"), metrics, StandardCharsets.UTF_8);

        StringBuilder users = new StringBuilder("seed,user,algorithm,k,ndcg\n");
        for (SeedPerUser s : perUsers) {
            for (Map.Entry<String, double[]> e : s.ndcgByAlgorithm().entrySet()) {
                double[] values = e.getValue();
                for (int i = 0; i < values.length; i++) {
                    users.append(s.seed()).append(',').append(s.userIds()[i]).append(',')
                            .append(e.getKey()).append(',').append(s.k()).append(',').append(values[i]).append('\n');
                }
            }
        }
        Files.writeString(dir.resolve("ndcg-per-user.csv"), users, StandardCharsets.UTF_8);
    }
}
