package vn.aeoc.business.dashboard.calc;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.entity.data.mysql.dashboard.DashboardPoint;
import vn.aeoc.entity.data.mysql.dashboard.DashboardTotals;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class DashboardCalculatorTest {

    @Test
    @DisplayName("TC-01: series theo ngày")
    void tc01_seriesByDay() {
        LocalDate from = LocalDate.of(2026, 11, 1);
        LocalDate to = LocalDate.of(2026, 11, 5);

        List<RevenueDay> revenues = List.of(
                new RevenueDay(LocalDate.of(2026, 10, 31), 99000L, 1L),
                new RevenueDay(LocalDate.of(2026, 11, 2), 99000L, 1L),
                new RevenueDay(LocalDate.of(2026, 11, 4), 348000L, 2L)
        );
        List<CountDay> counts = List.of(
                new CountDay(LocalDate.of(2026, 11, 1), 3L),
                new CountDay(LocalDate.of(2026, 11, 4), 1L)
        );
        List<DownloadDay> downloads = List.of(
                new DownloadDay(LocalDate.of(2026, 11, 2), 5L, 2L),
                new DownloadDay(LocalDate.of(2026, 11, 5), 1L, 0L)
        );

        List<DashboardPoint> series = DashboardCalculator.series(from, to, "DAY", revenues, counts, downloads);

        assertThat(series).hasSize(5);

        assertThat(series.get(0)).isEqualTo(DashboardPoint.builder()
                .period("2026-11-01").revenue(0L).paidOrders(0L).newCustomers(3L).downloads(0L).build());
        assertThat(series.get(1)).isEqualTo(DashboardPoint.builder()
                .period("2026-11-02").revenue(99000L).paidOrders(1L).newCustomers(0L).downloads(5L).build());
        assertThat(series.get(2)).isEqualTo(DashboardPoint.builder()
                .period("2026-11-03").revenue(0L).paidOrders(0L).newCustomers(0L).downloads(0L).build());
        assertThat(series.get(3)).isEqualTo(DashboardPoint.builder()
                .period("2026-11-04").revenue(348000L).paidOrders(2L).newCustomers(1L).downloads(0L).build());
        assertThat(series.get(4)).isEqualTo(DashboardPoint.builder()
                .period("2026-11-05").revenue(0L).paidOrders(0L).newCustomers(0L).downloads(1L).build());
    }

    @Test
    @DisplayName("TC-02: series theo tháng")
    void tc02_seriesByMonth() {
        LocalDate from = LocalDate.of(2026, 10, 30);
        LocalDate to = LocalDate.of(2026, 12, 2);

        List<RevenueDay> revenues = List.of(
                new RevenueDay(LocalDate.of(2026, 10, 30), 99000L, 1L),
                new RevenueDay(LocalDate.of(2026, 10, 31), 249000L, 1L),
                new RevenueDay(LocalDate.of(2026, 11, 15), 99000L, 1L),
                new RevenueDay(LocalDate.of(2026, 12, 2), 948000L, 1L)
        );
        List<CountDay> counts = List.of(
                new CountDay(LocalDate.of(2026, 11, 1), 2L),
                new CountDay(LocalDate.of(2026, 11, 30), 3L)
        );
        List<DownloadDay> downloads = List.of(
                new DownloadDay(LocalDate.of(2026, 10, 31), 4L, 1L),
                new DownloadDay(LocalDate.of(2026, 12, 1), 2L, 2L)
        );

        List<DashboardPoint> series = DashboardCalculator.series(from, to, "MONTH", revenues, counts, downloads);

        assertThat(series).hasSize(3);
        assertThat(series.get(0)).isEqualTo(DashboardPoint.builder()
                .period("2026-10").revenue(348000L).paidOrders(2L).newCustomers(0L).downloads(4L).build());
        assertThat(series.get(1)).isEqualTo(DashboardPoint.builder()
                .period("2026-11").revenue(99000L).paidOrders(1L).newCustomers(5L).downloads(0L).build());
        assertThat(series.get(2)).isEqualTo(DashboardPoint.builder()
                .period("2026-12").revenue(948000L).paidOrders(1L).newCustomers(0L).downloads(2L).build());

        // (a) khoảng 2026-11-05 -> 2026-11-20 rỗng dữ liệu
        List<DashboardPoint> seriesA = DashboardCalculator.series(
                LocalDate.of(2026, 11, 5), LocalDate.of(2026, 11, 20), "MONTH",
                List.of(), List.of(), List.of()
        );
        assertThat(seriesA).hasSize(1);
        assertThat(seriesA.get(0)).isEqualTo(DashboardPoint.builder()
                .period("2026-11").revenue(0L).paidOrders(0L).newCustomers(0L).downloads(0L).build());

        // (b) khoảng 2025-11-13 -> 2026-11-12 rỗng dữ liệu
        List<DashboardPoint> seriesB = DashboardCalculator.series(
                LocalDate.of(2025, 11, 13), LocalDate.of(2026, 11, 12), "MONTH",
                List.of(), List.of(), List.of()
        );
        assertThat(seriesB).hasSize(13);
        assertThat(seriesB.get(0).getPeriod()).isEqualTo("2025-11");
        assertThat(seriesB.get(12).getPeriod()).isEqualTo("2026-11");
        for (DashboardPoint p : seriesB) {
            assertThat(p.getRevenue()).isZero();
            assertThat(p.getPaidOrders()).isZero();
            assertThat(p.getNewCustomers()).isZero();
            assertThat(p.getDownloads()).isZero();
        }
    }

    @Test
    @DisplayName("TC-03: totals")
    void tc03_totals() {
        // Bộ A (bỏ dòng ngoài khoảng trước khi gọi)
        List<RevenueDay> revenues = List.of(
                new RevenueDay(LocalDate.of(2026, 11, 2), 99000L, 1L),
                new RevenueDay(LocalDate.of(2026, 11, 4), 348000L, 2L)
        );
        List<CountDay> counts = List.of(
                new CountDay(LocalDate.of(2026, 11, 1), 3L),
                new CountDay(LocalDate.of(2026, 11, 4), 1L)
        );
        List<DownloadDay> downloads = List.of(
                new DownloadDay(LocalDate.of(2026, 11, 2), 5L, 2L),
                new DownloadDay(LocalDate.of(2026, 11, 5), 1L, 0L)
        );

        DashboardTotals totals = DashboardCalculator.totals(revenues, counts, downloads);
        assertThat(totals.getRevenue()).isEqualTo(447000L);
        assertThat(totals.getPaidOrders()).isEqualTo(3L);
        assertThat(totals.getNewCustomers()).isEqualTo(4L);
        assertThat(totals.getDownloads()).isEqualTo(6L);
        assertThat(totals.getPremiumDownloads()).isEqualTo(2L);
        assertThat(totals.getPremiumRatio()).isEqualTo(0.3333);
        assertThat(totals.getFrom()).isNull();
        assertThat(totals.getTo()).isNull();

        // (a) danh sách rỗng
        DashboardTotals empty = DashboardCalculator.totals(List.of(), List.of(), List.of());
        assertThat(empty.getRevenue()).isZero();
        assertThat(empty.getPaidOrders()).isZero();
        assertThat(empty.getNewCustomers()).isZero();
        assertThat(empty.getDownloads()).isZero();
        assertThat(empty.getPremiumDownloads()).isZero();
        assertThat(empty.getPremiumRatio()).isEqualTo(0.0);
        assertThat(empty.getFrom()).isNull();
        assertThat(empty.getTo()).isNull();

        // (b) downloads (d, 214, 52)
        List<DownloadDay> dls = List.of(new DownloadDay(LocalDate.of(2026, 11, 1), 214L, 52L));
        DashboardTotals totalsB = DashboardCalculator.totals(List.of(), List.of(), dls);
        assertThat(totalsB.getRevenue()).isZero();
        assertThat(totalsB.getPaidOrders()).isZero();
        assertThat(totalsB.getNewCustomers()).isZero();
        assertThat(totalsB.getDownloads()).isEqualTo(214L);
        assertThat(totalsB.getPremiumDownloads()).isEqualTo(52L);
        assertThat(totalsB.getPremiumRatio()).isEqualTo(0.243);
        assertThat(totalsB.getFrom()).isNull();
        assertThat(totalsB.getTo()).isNull();
    }

    @Test
    @DisplayName("TC-04: resolveGroupBy, previousRange")
    void tc04_resolveGroupByAndPreviousRange() {
        // resolveGroupBy: ("month", 30), ("DAY", 200), (null, 92), (null, 93), ("week", 10), ("", 366)
        assertThat(DashboardCalculator.resolveGroupBy("month", 30)).isEqualTo("MONTH");
        assertThat(DashboardCalculator.resolveGroupBy("DAY", 200)).isEqualTo("DAY");
        assertThat(DashboardCalculator.resolveGroupBy(null, 92)).isEqualTo("DAY");
        assertThat(DashboardCalculator.resolveGroupBy(null, 93)).isEqualTo("MONTH");
        assertThat(DashboardCalculator.resolveGroupBy("week", 10)).isEqualTo("DAY");
        assertThat(DashboardCalculator.resolveGroupBy("", 366)).isEqualTo("MONTH");

        // previousRange: (2026-11-06, 2026-11-12), (2026-11-12, 2026-11-12), (2026-03-01, 2026-03-31)
        DateRange r1 = DashboardCalculator.previousRange(LocalDate.of(2026, 11, 6), LocalDate.of(2026, 11, 12));
        assertThat(r1).isEqualTo(new DateRange(LocalDate.of(2026, 10, 30), LocalDate.of(2026, 11, 5)));

        DateRange r2 = DashboardCalculator.previousRange(LocalDate.of(2026, 11, 12), LocalDate.of(2026, 11, 12));
        assertThat(r2).isEqualTo(new DateRange(LocalDate.of(2026, 11, 11), LocalDate.of(2026, 11, 11)));

        DateRange r3 = DashboardCalculator.previousRange(LocalDate.of(2026, 3, 1), LocalDate.of(2026, 3, 31));
        assertThat(r3).isEqualTo(new DateRange(LocalDate.of(2026, 1, 29), LocalDate.of(2026, 2, 28)));
    }
}
