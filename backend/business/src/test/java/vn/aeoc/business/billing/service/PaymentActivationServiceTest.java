package vn.aeoc.business.billing.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import vn.aeoc.business.billing.repository.PaymentOrderRepository;
import vn.aeoc.business.billing.repository.PlanRepository;
import vn.aeoc.business.billing.repository.SubscriptionRepository;
import vn.aeoc.entity.data.mysql.billing.PaymentOrder;
import vn.aeoc.entity.data.mysql.billing.Plan;
import vn.aeoc.entity.data.mysql.billing.Subscription;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static vn.entity.backend.Tables.SUBSCRIPTION;

class PaymentActivationServiceTest {
    private final PaymentOrderRepository paymentOrderRepository = mock(PaymentOrderRepository.class);
    private final SubscriptionRepository subscriptionRepository = mock(SubscriptionRepository.class);
    private final PlanRepository planRepository = mock(PlanRepository.class);
    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);

    private PaymentActivationService activationService;

    @BeforeEach
    void setUp() {
        reset(paymentOrderRepository, subscriptionRepository, planRepository, publisher);
        activationService = new PaymentActivationService(paymentOrderRepository, subscriptionRepository, planRepository, publisher);
    }

    @Test
    @DisplayName("TC-07: Kích hoạt lần đầu tạo dòng ACTIVE với đúng kỳ hạn")
    void tc07_activateFirstTime() {
        LocalDate today = LocalDate.of(2026, 11, 10);
        when(paymentOrderRepository.markPaid(eq(1), any(), any())).thenReturn(1);
        when(subscriptionRepository.findActiveForUpdate(100)).thenReturn(null);

        PaymentOrder orderYear = new PaymentOrder();
        orderYear.setId(1);
        orderYear.setUserId(100);
        orderYear.setPlanId(2);
        orderYear.setCycle("YEAR");

        activationService.activate(orderYear, "REF1", "{}", today);

        ArgumentCaptor<Subscription> captor = ArgumentCaptor.forClass(Subscription.class);
        verify(subscriptionRepository).insert(captor.capture());
        Subscription inserted = captor.getValue();
        assertThat(inserted.getStartDate()).isEqualTo(today);
        assertThat(inserted.getEndDate()).isEqualTo(LocalDate.of(2027, 11, 10));
        assertThat(inserted.getStatus()).isEqualTo("ACTIVE");

        // Test tháng 31/01/2027 + MONTH -> 28/02/2027
        LocalDate jan31 = LocalDate.of(2027, 1, 31);
        PaymentOrder orderMonth = new PaymentOrder();
        orderMonth.setId(2);
        orderMonth.setUserId(100);
        orderMonth.setPlanId(2);
        orderMonth.setCycle("MONTH");

        when(paymentOrderRepository.markPaid(eq(2), any(), any())).thenReturn(1);
        activationService.activate(orderMonth, "REF2", "{}", jan31);
        verify(subscriptionRepository, times(2)).insert(captor.capture());
        Subscription second = captor.getValue();
        assertThat(second.getStartDate()).isEqualTo(jan31);
        assertThat(second.getEndDate()).isEqualTo(LocalDate.of(2027, 2, 28));
    }

    @Test
    @DisplayName("TC-08: Gia hạn cùng gói cộng nối tiếp từ end_date cũ")
    void tc08_renewSamePlan() {
        LocalDate today = LocalDate.of(2026, 11, 10);
        when(paymentOrderRepository.markPaid(eq(3), any(), any())).thenReturn(1);

        Subscription activeSub = new Subscription();
        activeSub.setId(50);
        activeSub.setUserId(100);
        activeSub.setPlanId(2);
        activeSub.setCycle("MONTH");
        activeSub.setEndDate(LocalDate.of(2026, 11, 12));
        when(subscriptionRepository.findActiveForUpdate(100)).thenReturn(activeSub);

        PaymentOrder orderMonth = new PaymentOrder();
        orderMonth.setId(3);
        orderMonth.setUserId(100);
        orderMonth.setPlanId(2);
        orderMonth.setCycle("MONTH");

        activationService.activate(orderMonth, "REF3", "{}", today);

        verify(subscriptionRepository).updateByCondition(any(), eq(activeSub), any(), any(), any(), any());
        assertThat(activeSub.getEndDate()).isEqualTo(LocalDate.of(2026, 12, 12));
        assertThat(activeSub.getOrderId()).isEqualTo(3);
        assertThat(activeSub.getAutoRenew()).isEqualTo(1);
    }

    @Test
    @DisplayName("TC-22: Gia hạn cùng gói bật lại auto_renew: dòng ACTIVE Pro auto_renew = 0, đơn mới Pro MONTH -> updateByCondition nhận autoRenew = 1 và danh sách cột có AUTO_RENEW; end_date + 1 tháng")
    void tc22_renewSamePlanReenablesAutoRenew() {
        LocalDate today = LocalDate.of(2026, 11, 10);
        when(paymentOrderRepository.markPaid(eq(7), any(), any())).thenReturn(1);

        Subscription activeSub = new Subscription();
        activeSub.setId(55);
        activeSub.setUserId(100);
        activeSub.setPlanId(2);
        activeSub.setCycle("MONTH");
        activeSub.setEndDate(LocalDate.of(2026, 11, 15));
        activeSub.setAutoRenew(0); // Đã huỷ trước đó
        when(subscriptionRepository.findActiveForUpdate(100)).thenReturn(activeSub);

        PaymentOrder orderMonth = new PaymentOrder();
        orderMonth.setId(7);
        orderMonth.setUserId(100);
        orderMonth.setPlanId(2);
        orderMonth.setCycle("MONTH");

        activationService.activate(orderMonth, "REF7", "{}", today);

        verify(subscriptionRepository).updateByCondition(
                any(),
                eq(activeSub),
                eq(SUBSCRIPTION.END_DATE),
                eq(SUBSCRIPTION.CYCLE),
                eq(SUBSCRIPTION.ORDER_ID),
                eq(SUBSCRIPTION.AUTO_RENEW)
        );
        assertThat(activeSub.getAutoRenew()).isEqualTo(1);
        assertThat(activeSub.getEndDate()).isEqualTo(LocalDate.of(2026, 12, 15));
    }

    @Test
    @DisplayName("TC-09: Đổi gói: huỷ gói cũ, bắt đầu gói mới từ hôm nay và cộng ngày quy đổi")
    void tc09_upgradePlanWithCredit() {
        LocalDate today = LocalDate.of(2026, 11, 10);
        when(paymentOrderRepository.markPaid(eq(4), any(), any())).thenReturn(1);

        // Đang có Pro YEAR còn đến 29/05/2027 (200 ngày)
        Subscription activeSub = new Subscription();
        activeSub.setId(50);
        activeSub.setUserId(100);
        activeSub.setPlanId(2);
        activeSub.setCycle("YEAR");
        activeSub.setEndDate(LocalDate.of(2027, 5, 29));
        when(subscriptionRepository.findActiveForUpdate(100)).thenReturn(activeSub);

        Plan pro = new Plan();
        pro.setId(2);
        pro.setYearlyMonthlyPrice(79000L);
        pro.setMonthlyPrice(99000L);

        Plan studio = new Plan();
        studio.setId(3);
        studio.setYearlyMonthlyPrice(199000L);
        studio.setMonthlyPrice(249000L);

        when(planRepository.getById(2)).thenReturn(pro);
        when(planRepository.getById(3)).thenReturn(studio);

        PaymentOrder studioOrder = new PaymentOrder();
        studioOrder.setId(4);
        studioOrder.setUserId(100);
        studioOrder.setPlanId(3);
        studioOrder.setCycle("MONTH");

        activationService.activate(studioOrder, "REF4", "{}", today);

        verify(subscriptionRepository).updateStatus(50, "CANCELLED");

        ArgumentCaptor<Subscription> captor = ArgumentCaptor.forClass(Subscription.class);
        verify(subscriptionRepository).insert(captor.capture());
        Subscription inserted = captor.getValue();
        assertThat(inserted.getPlanId()).isEqualTo(3);
        assertThat(inserted.getStartDate()).isEqualTo(today);
        // today (10/11) + 1 tháng = 10/12/2026 + 63 ngày = 11/02/2027
        assertThat(inserted.getEndDate()).isEqualTo(LocalDate.of(2027, 2, 11));
    }

    @Test
    @DisplayName("TC-10: Subscription quá hạn chưa chạy 00:10 thì chuyển EXPIRED và tạo mới")
    void tc10_expiredSubActivation() {
        LocalDate today = LocalDate.of(2026, 11, 10);
        when(paymentOrderRepository.markPaid(eq(5), any(), any())).thenReturn(1);

        Subscription activeSub = new Subscription();
        activeSub.setId(60);
        activeSub.setUserId(100);
        activeSub.setPlanId(2);
        activeSub.setEndDate(LocalDate.of(2026, 11, 9)); // Hết hạn hôm qua
        when(subscriptionRepository.findActiveForUpdate(100)).thenReturn(activeSub);

        PaymentOrder orderMonth = new PaymentOrder();
        orderMonth.setId(5);
        orderMonth.setUserId(100);
        orderMonth.setPlanId(2);
        orderMonth.setCycle("MONTH");

        activationService.activate(orderMonth, "REF5", "{}", today);

        verify(subscriptionRepository).updateStatus(60, "EXPIRED");
        ArgumentCaptor<Subscription> captor = ArgumentCaptor.forClass(Subscription.class);
        verify(subscriptionRepository).insert(captor.capture());
        Subscription inserted = captor.getValue();
        assertThat(inserted.getStartDate()).isEqualTo(today);
        assertThat(inserted.getEndDate()).isEqualTo(LocalDate.of(2026, 12, 10));
    }

    @Test
    @DisplayName("TC-11: Gọi activate hai lần cùng đơn thì lần 2 không thay đổi gì")
    void tc11_activateDuplicate() {
        LocalDate today = LocalDate.of(2026, 11, 10);
        PaymentOrder order = new PaymentOrder();
        order.setId(6);
        order.setCode("DB2611100001");
        order.setUserId(100);

        // Lần 1: markPaid trả về 1
        when(paymentOrderRepository.markPaid(eq(6), any(), any())).thenReturn(1);
        activationService.activate(order, "REF6", "{}", today);
        verify(subscriptionRepository).findActiveForUpdate(100);

        // Lần 2: markPaid trả về 0 (đơn đã xử lý)
        when(paymentOrderRepository.markPaid(eq(6), any(), any())).thenReturn(0);
        when(paymentOrderRepository.getById(6)).thenReturn(order);
        activationService.activate(order, "REF6", "{}", today);

        // findActiveForUpdate chỉ được gọi 1 lần (ở lần 1)
        verify(subscriptionRepository, times(1)).findActiveForUpdate(anyInt());
    }

    @Test
    @DisplayName("Tiền tới khi đơn đã EXPIRED hoặc CANCELLED: không kích hoạt gói, chỉ ghi log để hoàn tay")
    void latePaymentDoesNotActivate() {
        for (String status : new String[]{"EXPIRED", "CANCELLED"}) {
            PaymentOrder order = new PaymentOrder();
            order.setId(77);
            order.setCode("DB77");
            order.setUserId(100);
            order.setStatus(status);
            when(paymentOrderRepository.markPaid(eq(77), any(), any())).thenReturn(0);
            when(paymentOrderRepository.getById(77)).thenReturn(order);

            activationService.activate(order, "REF", "{}", LocalDate.of(2026, 11, 10));

            verifyNoInteractions(subscriptionRepository, publisher);
        }
    }
}
