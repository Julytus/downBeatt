package vn.aeoc.business.recommend.stats;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.entity.data.mysql.recommend.PositionStat;
import vn.aeoc.entity.data.mysql.recommend.RecommendStats;
import vn.aeoc.entity.data.mysql.recommend.StatsRow;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class StatsCalculatorTest {

    @Test
    @DisplayName("TC-03: StatsCalculator compute với dữ liệu §9.1")
    void tc03_computeData91() {
        LocalDateTime t = LocalDateTime.of(2026, 11, 12, 10, 0, 0);

        List<ImpressionRow> impressions = List.of(
                new ImpressionRow(1L, "cbf-full", "PROFILE", List.of(10, 11, 12)),
                new ImpressionRow(2L, "cbf-full", "PROFILE", List.of(11, 13)),
                new ImpressionRow(3L, "cbf-full", "POPULAR", List.of(20, 21, 22, 23)),
                new ImpressionRow(4L, "cbf-full", "POPULAR", List.of(20, 22))
        );

        List<EventRow> events = List.of(
                new EventRow(1L, "VIEW", 5, 11, t),
                new EventRow(1L, "VIEW", 5, 11, t.plusMinutes(2)),
                new EventRow(1L, "VIEW", 5, 99, t),
                new EventRow(2L, "VIEW", null, 13, t),
                new EventRow(3L, "VIEW", 7, 20, t),
                new EventRow(3L, "VIEW", 7, 23, t.plusMinutes(1)),
                new EventRow(3L, "DISMISS", 7, 21, t),
                new EventRow(4L, "DISMISS", 8, 20, t)
        );

        List<DownloadRow> downloads = List.of(
                new DownloadRow(5, 11, t.plusMinutes(10)),
                new DownloadRow(7, 20, t.plusMinutes(31)),
                new DownloadRow(7, 23, t.minusMinutes(1)),
                new DownloadRow(9, 11, t.plusMinutes(5))
        );

        RecommendStats res = StatsCalculator.compute(impressions, events, downloads, 30);

        StatsRow summary = res.getSummary();
        assertThat(summary.getImpressions()).isEqualTo(4L);
        assertThat(summary.getClicked()).isEqualTo(3L);
        assertThat(summary.getCtr()).isEqualTo(0.75);
        assertThat(summary.getDownloaded()).isEqualTo(1L);
        assertThat(summary.getDownloadRate()).isEqualTo(0.25);
        assertThat(summary.getDismissals()).isEqualTo(2L);
        assertThat(summary.getDismissRate()).isEqualTo(0.5);

        List<StatsRow> byVariant = res.getByVariant();
        assertThat(byVariant).hasSize(2);
        StatsRow profileRow = byVariant.get(0);
        assertThat(profileRow.getStrategy()).isEqualTo("PROFILE");
        assertThat(profileRow.getImpressions()).isEqualTo(2L);
        assertThat(profileRow.getClicked()).isEqualTo(2L);
        assertThat(profileRow.getCtr()).isEqualTo(1.0);
        assertThat(profileRow.getDownloaded()).isEqualTo(1L);
        assertThat(profileRow.getDownloadRate()).isEqualTo(0.5);
        assertThat(profileRow.getDismissals()).isEqualTo(0L);
        assertThat(profileRow.getDismissRate()).isEqualTo(0.0);

        StatsRow popRow = byVariant.get(1);
        assertThat(popRow.getStrategy()).isEqualTo("POPULAR");
        assertThat(popRow.getImpressions()).isEqualTo(2L);
        assertThat(popRow.getClicked()).isEqualTo(1L);
        assertThat(popRow.getCtr()).isEqualTo(0.5);
        assertThat(popRow.getDownloaded()).isEqualTo(0L);
        assertThat(popRow.getDownloadRate()).isEqualTo(0.0);
        assertThat(popRow.getDismissals()).isEqualTo(2L);
        assertThat(popRow.getDismissRate()).isEqualTo(1.0);

        List<PositionStat> byPosition = res.getByPosition();
        assertThat(byPosition).hasSize(4);
        assertThat(byPosition.get(0)).isEqualTo(new PositionStat(1, 4L, 1L, 0.25));
        assertThat(byPosition.get(1)).isEqualTo(new PositionStat(2, 4L, 2L, 0.5));
        assertThat(byPosition.get(2)).isEqualTo(new PositionStat(3, 2L, 0L, 0.0));
        assertThat(byPosition.get(3)).isEqualTo(new PositionStat(4, 1L, 1L, 1.0));
    }

    @Test
    @DisplayName("TC-03: Dung sai CLOCK_SKEW_SECONDS khi đếm lượt tải")
    void tc03_clockSkewTolerance() {
        LocalDateTime t = LocalDateTime.of(2026, 11, 12, 10, 0, 0);

        List<ImpressionRow> impressions = List.of(
                new ImpressionRow(1L, "cbf-full", "PROFILE", List.of(10)),
                new ImpressionRow(2L, "cbf-full", "PROFILE", List.of(20))
        );

        List<EventRow> events = List.of(
                new EventRow(1L, "VIEW", 5, 10, t),
                new EventRow(2L, "VIEW", 6, 20, t)
        );

        // tải lúc t − CLOCK_SKEW_SECONDS được đếm, t − CLOCK_SKEW_SECONDS − 1 không đếm
        List<DownloadRow> downloads = List.of(
                new DownloadRow(5, 10, t.minusSeconds(StatsCalculator.CLOCK_SKEW_SECONDS)),
                new DownloadRow(6, 20, t.minusSeconds(StatsCalculator.CLOCK_SKEW_SECONDS + 1))
        );

        RecommendStats res = StatsCalculator.compute(impressions, events, downloads, 30);

        assertThat(res.getSummary().getDownloaded()).isEqualTo(1L);
        assertThat(res.getByVariant().get(0).getDownloaded()).isEqualTo(1L);
    }

    @Test
    @DisplayName("TC-04: StatsCalculator biên")
    void tc04_edgeCases() {
        // (a) không impression
        RecommendStats resEmpty = StatsCalculator.compute(List.of(), List.of(), List.of(), 30);
        assertThat(resEmpty.getSummary().getImpressions()).isEqualTo(0L);
        assertThat(resEmpty.getSummary().getCtr()).isEqualTo(0.0);
        assertThat(resEmpty.getByVariant()).isEmpty();
        assertThat(resEmpty.getByPosition()).isEmpty();

        // (b) 1 impression không sự kiện
        ImpressionRow single = new ImpressionRow(10L, "cbf-full", "PROFILE", List.of(1, 2, 3));
        RecommendStats resSingle = StatsCalculator.compute(List.of(single), List.of(), List.of(), 30);
        assertThat(resSingle.getSummary().getImpressions()).isEqualTo(1L);
        assertThat(resSingle.getSummary().getClicked()).isEqualTo(0L);
        assertThat(resSingle.getSummary().getCtr()).isEqualTo(0.0);
        assertThat(resSingle.getSummary().getDownloaded()).isEqualTo(0L);
        assertThat(resSingle.getSummary().getDownloadRate()).isEqualTo(0.0);
        assertThat(resSingle.getSummary().getDismissals()).isEqualTo(0L);
        assertThat(resSingle.getSummary().getDismissRate()).isEqualTo(0.0);
        assertThat(resSingle.getByPosition()).hasSize(3);
        for (PositionStat pos : resSingle.getByPosition()) {
            assertThat(pos.getImpressions()).isEqualTo(1L);
            assertThat(pos.getClicks()).isEqualTo(0L);
            assertThat(pos.getCtr()).isEqualTo(0.0);
        }

        // (c) thêm nhóm PREFERENCE và variant "b-test"
        List<ImpressionRow> multi = List.of(
                new ImpressionRow(1L, "cbf-full", "POPULAR", List.of(1)),
                new ImpressionRow(2L, "cbf-full", "PREFERENCE", List.of(1)),
                new ImpressionRow(3L, "cbf-full", "PROFILE", List.of(1)),
                new ImpressionRow(4L, "b-test", "POPULAR", List.of(1)),
                new ImpressionRow(5L, "b-test", "PROFILE", List.of(1))
        );
        RecommendStats resMulti = StatsCalculator.compute(multi, List.of(), List.of(), 30);
        List<StatsRow> rows = resMulti.getByVariant();
        assertThat(rows).extracting(r -> r.getVariant() + ":" + r.getStrategy())
                .containsExactly(
                        "b-test:PROFILE",
                        "b-test:POPULAR",
                        "cbf-full:PROFILE",
                        "cbf-full:PREFERENCE",
                        "cbf-full:POPULAR"
                );
    }
}
