package vn.aeoc.business.billing.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.billing.repository.SubscriptionRepository;
import vn.aeoc.entity.data.mysql.billing.Plan;
import vn.aeoc.entity.data.mysql.billing.Subscription;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class SubscriptionServiceTest {
    private final SubscriptionRepository repository = mock(SubscriptionRepository.class);
    private final PlanService planService = mock(PlanService.class);

    private final LocalDate fixedToday = LocalDate.of(2026, 11, 10);
    private final Clock clock = Clock.fixed(
            Instant.parse("2026-11-10T10:00:00Z"),
            ZoneId.of("Asia/Ho_Chi_Minh")
    );

    private SubscriptionService subscriptionService;
    private Plan proPlan;
    private Plan freePlan;

    @BeforeEach
    void setUp() {
        reset(repository, planService);
        subscriptionService = new SubscriptionService(
                repository,
                new QueryExecutor(Runnable::run),
                planService,
                clock
        );

        proPlan = new Plan();
        proPlan.setId(2);
        proPlan.setCode("pro");
        proPlan.setName("Pro");

        freePlan = new Plan();
        freePlan.setId(1);
        freePlan.setCode("free");
        freePlan.setName("Miễn phí");

        when(planService.getById(2)).thenReturn(proPlan);
        when(planService.findByCode("free")).thenReturn(freePlan);
    }

    @Test
    @DisplayName("TC-18: cancel đặt cờ autoRenew = 0, giữ ngày, không đổi status")
    void tc18_cancelSetsFlagKeepsDates() {
        Subscription activeSub = new Subscription();
        activeSub.setId(10);
        activeSub.setUserId(1);
        activeSub.setPlanId(2);
        activeSub.setCycle("YEAR");
        activeSub.setStatus("ACTIVE");
        activeSub.setStartDate(LocalDate.of(2026, 11, 10));
        activeSub.setEndDate(LocalDate.of(2026, 11, 20)); // hôm nay + 10 ngày
        activeSub.setAutoRenew(1);

        when(repository.findActiveByUserId(1, fixedToday)).thenReturn(activeSub);

        Subscription res = subscriptionService.cancel(1);

        verify(repository, times(1)).disableAutoRenew(10);
        verify(repository, never()).updateStatus(anyInt(), anyString());
        assertThat(res.getAutoRenew()).isEqualTo(0);
        assertThat(res.getEndDate()).isEqualTo(LocalDate.of(2026, 11, 20));
        assertThat(res.getStartDate()).isEqualTo(LocalDate.of(2026, 11, 10));
        assertThat(res.getPlanCode()).isEqualTo("pro");
        assertThat(res.getPlanName()).isEqualTo("Pro");
    }

    @Test
    @DisplayName("TC-19: cancel khi không có gói ném NO_ACTIVE_PLAN")
    void tc19_cancelWithoutActivePlan() {
        when(repository.findActiveByUserId(1, fixedToday)).thenReturn(null);

        assertThatThrownBy(() -> subscriptionService.cancel(1))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.NO_ACTIVE_PLAN)
                .hasMessage("Bạn chưa có gói trả phí nào để huỷ");

        verify(repository, never()).disableAutoRenew(anyInt());
    }

    @Test
    @DisplayName("TC-20: cancel dòng ACTIVE đã quá hạn (00:10 chưa chạy) ném NO_ACTIVE_PLAN")
    void tc20_cancelOverdueActiveSubThrowsNoActivePlan() {
        // findActiveByUserId tra cứu với 'today': dòng quá hạn (end_date < today) trả về null
        when(repository.findActiveByUserId(1, fixedToday)).thenReturn(null);

        assertThatThrownBy(() -> subscriptionService.cancel(1))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.NO_ACTIVE_PLAN)
                .hasMessage("Bạn chưa có gói trả phí nào để huỷ");

        verify(repository, never()).disableAutoRenew(anyInt());
    }

    @Test
    @DisplayName("TC-21: my gói Miễn phí khi không có dòng còn hạn")
    void tc21_myFreePlan() {
        when(repository.findActiveByUserId(1, fixedToday)).thenReturn(null);

        Subscription res = subscriptionService.my(1);

        assertThat(res).isNotNull();
        assertThat(res.getPlanCode()).isEqualTo("free");
        assertThat(res.getPlanName()).isEqualTo("Miễn phí");
        assertThat(res.getEndDate()).isNull();
        assertThat(res.getCycle()).isNull();
        assertThat(res.getStartDate()).isNull();
        assertThat(res.getAutoRenew()).isNull();
    }

    @Test
    @DisplayName("my gói Pro khi có dòng còn hạn")
    void myActivePlan() {
        Subscription activeSub = new Subscription();
        activeSub.setId(10);
        activeSub.setUserId(1);
        activeSub.setPlanId(2);
        activeSub.setCycle("YEAR");
        activeSub.setStatus("ACTIVE");
        activeSub.setStartDate(LocalDate.of(2026, 11, 10));
        activeSub.setEndDate(LocalDate.of(2027, 11, 10));
        activeSub.setAutoRenew(1);

        when(repository.findActiveByUserId(1, fixedToday)).thenReturn(activeSub);

        Subscription res = subscriptionService.my(1);

        assertThat(res.getPlanCode()).isEqualTo("pro");
        assertThat(res.getPlanName()).isEqualTo("Pro");
        assertThat(res.getCycle()).isEqualTo("YEAR");
        assertThat(res.getStartDate()).isEqualTo(LocalDate.of(2026, 11, 10));
        assertThat(res.getEndDate()).isEqualTo(LocalDate.of(2027, 11, 10));
        assertThat(res.getAutoRenew()).isEqualTo(1);
    }

    @Test
    @DisplayName("cancel lặp lại khi đã huỷ (autoRenew = 0) vẫn trả 200 trạng thái hiện tại")
    void cancelRepeat() {
        Subscription activeSub = new Subscription();
        activeSub.setId(10);
        activeSub.setUserId(1);
        activeSub.setPlanId(2);
        activeSub.setCycle("YEAR");
        activeSub.setStatus("ACTIVE");
        activeSub.setStartDate(LocalDate.of(2026, 11, 10));
        activeSub.setEndDate(LocalDate.of(2027, 11, 10));
        activeSub.setAutoRenew(0); // Đã huỷ từ trước

        when(repository.findActiveByUserId(1, fixedToday)).thenReturn(activeSub);

        Subscription res = subscriptionService.cancel(1);

        verify(repository, times(1)).disableAutoRenew(10);
        assertThat(res.getAutoRenew()).isEqualTo(0);
        assertThat(res.getPlanCode()).isEqualTo("pro");
    }
}
