package vn.aeoc.business.dashboard.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.dashboard.repository.DashboardRepository;
import vn.aeoc.entity.data.mysql.dashboard.DashboardSummary;
import vn.aeoc.entity.data.mysql.dashboard.DashboardTopLut;
import vn.aeoc.entity.data.mysql.dashboard.PlanCustomers;
import vn.aeoc.entity.data.mysql.dashboard.PlanRevenue;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class DashboardServiceTest {

    private final ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
    private final LocalDateTime now20261112 = LocalDateTime.of(2026, 11, 12, 12, 0, 0);
    private final Clock clock = Clock.fixed(now20261112.atZone(zone).toInstant(), zone);

    private DashboardRepository repository;
    private DashboardService service;

    @BeforeEach
    void setUp() {
        repository = mock(DashboardRepository.class);
        QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
        service = new DashboardService(repository, clock, queryExecutor);
    }

    @Test
    @DisplayName("TC-05: DashboardService validate + khoảng")
    void tc05_serviceValidateAndDateRanges() {
        when(repository.revenueByDay(any(), any())).thenReturn(List.of());
        when(repository.newCustomersByDay(any(), any())).thenReturn(List.of());
        when(repository.downloadsByDay(any(), any())).thenReturn(List.of());
        when(repository.revenueByPlan(any(), any())).thenReturn(List.of());
        when(repository.paidCustomersByPlan(any())).thenReturn(List.of());
        when(repository.topLuts(any(), any(), anyInt())).thenReturn(List.of());
        when(repository.customerCount()).thenReturn(0L);

        // (a) from, to, groupBy null
        DashboardSummary resA = service.summary(null, null, null);
        LocalDateTime curFromA = LocalDateTime.of(2026, 10, 14, 0, 0, 0);
        LocalDateTime curToExA = LocalDateTime.of(2026, 11, 13, 0, 0, 0);
        LocalDateTime prevFromA = LocalDateTime.of(2026, 9, 14, 0, 0, 0);
        LocalDateTime prevToExA = LocalDateTime.of(2026, 10, 14, 0, 0, 0);

        verify(repository).revenueByDay(curFromA, curToExA);
        verify(repository).revenueByDay(prevFromA, prevToExA);

        assertThat(resA.getFrom()).isEqualTo("2026-10-14");
        assertThat(resA.getTo()).isEqualTo("2026-11-12");
        assertThat(resA.getGroupBy()).isEqualTo("DAY");
        assertThat(resA.getPrevious().getFrom()).isEqualTo("2026-09-14");
        assertThat(resA.getPrevious().getTo()).isEqualTo("2026-10-13");
        assertThat(resA.getSeries()).hasSize(30);

        // (b) to "2026-11-01" còn lại null
        reset(repository);
        when(repository.revenueByDay(any(), any())).thenReturn(List.of());
        when(repository.newCustomersByDay(any(), any())).thenReturn(List.of());
        when(repository.downloadsByDay(any(), any())).thenReturn(List.of());
        when(repository.revenueByPlan(any(), any())).thenReturn(List.of());
        when(repository.paidCustomersByPlan(any())).thenReturn(List.of());
        when(repository.topLuts(any(), any(), anyInt())).thenReturn(List.of());
        when(repository.customerCount()).thenReturn(0L);

        DashboardSummary resB = service.summary(null, "2026-11-01", null);
        assertThat(resB.getFrom()).isEqualTo("2026-10-03");
        assertThat(resB.getTo()).isEqualTo("2026-11-01");

        // (c) from "2026-13-01"
        reset(repository);
        assertThatThrownBy(() -> service.summary("2026-13-01", null, null))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(appEx.getMessage()).isEqualTo("Ngày không hợp lệ");
                });
        verifyNoInteractions(repository);

        // (d) from "2026-02-30", to "2026-03-01"
        reset(repository);
        assertThatThrownBy(() -> service.summary("2026-02-30", "2026-03-01", null))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(appEx.getMessage()).isEqualTo("Ngày không hợp lệ");
                });
        verifyNoInteractions(repository);

        // (e) to "abc"
        reset(repository);
        assertThatThrownBy(() -> service.summary(null, "abc", null))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(appEx.getMessage()).isEqualTo("Ngày không hợp lệ");
                });
        verifyNoInteractions(repository);

        // (f) from "2026-11-12", to "2026-11-01"
        reset(repository);
        assertThatThrownBy(() -> service.summary("2026-11-12", "2026-11-01", null))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(appEx.getMessage()).isEqualTo("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc");
                });
        verifyNoInteractions(repository);

        // (g) from "2025-11-11", to "2026-11-12"
        reset(repository);
        assertThatThrownBy(() -> service.summary("2025-11-11", "2026-11-12", null))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(appEx.getMessage()).isEqualTo("Khoảng thời gian tối đa 366 ngày");
                });
        verifyNoInteractions(repository);

        // (h) from "2025-11-12", to "2026-11-12"
        reset(repository);
        when(repository.revenueByDay(any(), any())).thenReturn(List.of());
        when(repository.newCustomersByDay(any(), any())).thenReturn(List.of());
        when(repository.downloadsByDay(any(), any())).thenReturn(List.of());
        when(repository.revenueByPlan(any(), any())).thenReturn(List.of());
        when(repository.paidCustomersByPlan(any())).thenReturn(List.of());
        when(repository.topLuts(any(), any(), anyInt())).thenReturn(List.of());
        when(repository.customerCount()).thenReturn(0L);

        DashboardSummary resH = service.summary("2025-11-12", "2026-11-12", null);
        assertThat(resH.getGroupBy()).isEqualTo("MONTH");
        assertThat(resH.getSeries()).hasSize(13);
    }

    @Test
    @DisplayName("TC-06: DashboardService ghép kết quả")
    void tc06_serviceCombineResults() {
        // Lần 1:
        when(repository.customerCount()).thenReturn(128L);
        when(repository.paidCustomersByPlan(any())).thenReturn(new ArrayList<>(List.of(
                PlanCustomers.builder().planCode("free").planName("Miễn phí").customers(0L).build(),
                PlanCustomers.builder().planCode("pro").planName("Pro").customers(7L).build(),
                PlanCustomers.builder().planCode("studio").planName("Studio").customers(2L).build()
        )));
        when(repository.revenueByPlan(any(), any())).thenReturn(List.of(
                PlanRevenue.builder().planCode("pro").planName("Pro").revenue(891000L).paidOrders(9L).build(),
                PlanRevenue.builder().planCode("studio").planName("Studio").revenue(498000L).paidOrders(2L).build()
        ));
        when(repository.topLuts(any(), any(), anyInt())).thenReturn(List.of(
                DashboardTopLut.builder().id(17).title("Lut 17").build(),
                DashboardTopLut.builder().id(8).title("Lut 8").build()
        ));
        when(repository.revenueByDay(any(), any())).thenReturn(List.of());
        when(repository.newCustomersByDay(any(), any())).thenReturn(List.of());
        when(repository.downloadsByDay(any(), any())).thenReturn(List.of());

        DashboardSummary s1 = service.summary(null, null, null);

        assertThat(s1.getActivePlans().getTotalCustomers()).isEqualTo(128L);
        assertThat(s1.getActivePlans().getItems()).hasSize(3);
        assertThat(s1.getActivePlans().getItems().get(0)).isEqualTo(
                PlanCustomers.builder().planCode("free").planName("Miễn phí").customers(119L).build()
        );
        assertThat(s1.getActivePlans().getItems().get(1)).isEqualTo(
                PlanCustomers.builder().planCode("pro").planName("Pro").customers(7L).build()
        );
        assertThat(s1.getActivePlans().getItems().get(2)).isEqualTo(
                PlanCustomers.builder().planCode("studio").planName("Studio").customers(2L).build()
        );

        assertThat(s1.getRevenueByPlan()).hasSize(2);
        assertThat(s1.getRevenueByPlan().get(0).getPlanCode()).isEqualTo("pro");
        assertThat(s1.getRevenueByPlan().get(1).getPlanCode()).isEqualTo("studio");

        assertThat(s1.getTopLuts()).hasSize(2);
        assertThat(s1.getTopLuts().get(0).getId()).isEqualTo(17);
        assertThat(s1.getTopLuts().get(1).getId()).isEqualTo(8);

        verify(repository).topLuts(any(), any(), eq(10));

        assertThat(s1.getSummary().getFrom()).isNull();
        assertThat(s1.getSummary().getTo()).isNull();
        assertThat(s1.getPrevious().getFrom()).isNotNull();
        assertThat(s1.getPrevious().getTo()).isNotNull();

        // Lần 2: customerCount 5 với pro 4, studio 3
        reset(repository);
        when(repository.customerCount()).thenReturn(5L);
        when(repository.paidCustomersByPlan(any())).thenReturn(new ArrayList<>(List.of(
                PlanCustomers.builder().planCode("free").planName("Miễn phí").customers(0L).build(),
                PlanCustomers.builder().planCode("pro").planName("Pro").customers(4L).build(),
                PlanCustomers.builder().planCode("studio").planName("Studio").customers(3L).build()
        )));
        when(repository.revenueByPlan(any(), any())).thenReturn(List.of());
        when(repository.topLuts(any(), any(), anyInt())).thenReturn(List.of());
        when(repository.revenueByDay(any(), any())).thenReturn(List.of());
        when(repository.newCustomersByDay(any(), any())).thenReturn(List.of());
        when(repository.downloadsByDay(any(), any())).thenReturn(List.of());

        DashboardSummary s2 = service.summary(null, null, null);

        assertThat(s2.getActivePlans().getTotalCustomers()).isEqualTo(5L);
        assertThat(s2.getActivePlans().getItems().get(0)).isEqualTo(
                PlanCustomers.builder().planCode("free").planName("Miễn phí").customers(0L).build()
        );
        assertThat(s2.getActivePlans().getItems().get(1).getCustomers()).isEqualTo(4L);
        assertThat(s2.getActivePlans().getItems().get(2).getCustomers()).isEqualTo(3L);
    }
}
