package vn.aeoc.business.billing.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.billing.repository.PaymentOrderRepository;
import vn.aeoc.business.billing.repository.SubscriptionRepository;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class BillingMaintenanceServiceTest {

    @Test
    @DisplayName("TC-15: Tác vụ 00:10 quét subscription quá hạn và đơn PENDING quá 24h")
    void tc15_billingMaintenance() {
        SubscriptionRepository subscriptionRepository = mock(SubscriptionRepository.class);
        PaymentOrderRepository paymentOrderRepository = mock(PaymentOrderRepository.class);

        BillingMaintenanceService maintenanceService = new BillingMaintenanceService(
                subscriptionRepository,
                paymentOrderRepository
        );

        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 0, 10);
        maintenanceService.expireOverdue(now);

        // Subscriptions có end_date < 2026-11-10 bị chuyển EXPIRED
        verify(subscriptionRepository).expireOverdue(eq(LocalDate.of(2026, 11, 10)));

        // Đơn PENDING tạo trước now - 24 giờ bị chuyển EXPIRED
        verify(paymentOrderRepository).expirePending(eq(now.minusHours(24)));
    }
}
