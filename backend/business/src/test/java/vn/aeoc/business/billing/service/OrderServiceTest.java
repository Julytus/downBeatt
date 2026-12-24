package vn.aeoc.business.billing.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import vn.aeoc.base.config.extention.paging.Page;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.billing.payos.PayosClient;
import vn.aeoc.business.billing.repository.PaymentOrderRepository;
import vn.aeoc.business.billing.repository.PlanRepository;
import vn.aeoc.business.billing.repository.SubscriptionRepository;
import vn.aeoc.business.lut.service.LutService;
import vn.aeoc.entity.data.mysql.billing.PaymentOrder;
import vn.aeoc.entity.data.mysql.billing.Plan;
import vn.aeoc.entity.data.mysql.billing.Subscription;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class OrderServiceTest {
    private final PaymentOrderRepository repository = mock(PaymentOrderRepository.class);
    private final PlanRepository planRepository = mock(PlanRepository.class);
    private final SubscriptionRepository subscriptionRepository = mock(SubscriptionRepository.class);
    private final PayosClient payosClient = mock(PayosClient.class);
    private final PaymentActivationService paymentActivationService = mock(PaymentActivationService.class);
    private final LutService lutService = mock(LutService.class);

    private final LocalDate fixedToday = LocalDate.of(2026, 11, 10);
    private final Clock clock = Clock.fixed(
            Instant.parse("2026-11-10T10:00:00Z"),
            ZoneId.of("Asia/Ho_Chi_Minh")
    );

    private OrderService orderService;
    private Plan proPlan;
    private Plan studioPlan;

    @BeforeEach
    void setUp() {
        reset(repository, planRepository, subscriptionRepository, payosClient, paymentActivationService, lutService);
        orderService = new OrderService(
                repository,
                new QueryExecutor(Runnable::run),
                planRepository,
                subscriptionRepository,
                payosClient,
                paymentActivationService,
                lutService,
                clock,
                "http://localhost:4500"
        );

        proPlan = new Plan();
        proPlan.setId(2);
        proPlan.setCode("pro");
        proPlan.setName("Pro");
        proPlan.setMonthlyPrice(99000L);
        proPlan.setYearlyMonthlyPrice(79000L);
        proPlan.setActive(1);

        studioPlan = new Plan();
        studioPlan.setId(3);
        studioPlan.setCode("studio");
        studioPlan.setName("Studio");
        studioPlan.setMonthlyPrice(249000L);
        studioPlan.setYearlyMonthlyPrice(199000L);
        studioPlan.setActive(1);

        when(planRepository.findByCode("pro")).thenReturn(proPlan);
        when(planRepository.findByCode("studio")).thenReturn(studioPlan);
        when(planRepository.getById(2)).thenReturn(proPlan);
        when(planRepository.getById(3)).thenReturn(studioPlan);
    }

    @Test
    @DisplayName("TC-06: Sinh mã đơn DB + yyMMdd + 4 số, thử lại khi trùng UNIQUE")
    void tc06_generateOrderCode() {
        when(repository.generateNextOrderCode(fixedToday))
                .thenReturn("DB2611100001", "DB2611100002");

        // Mô phỏng lần 1 trùng, lần 2 thành công
        when(repository.insertReturning(any(PaymentOrder.class)))
                .thenThrow(new RuntimeException("Duplicate entry"))
                .thenAnswer(inv -> {
                    PaymentOrder p = inv.getArgument(0);
                    p.setId(10);
                    return p;
                });

        when(payosClient.createLink(anyLong(), anyLong(), anyString(), anyString(), anyString(), anyLong(), anyString()))
                .thenReturn(new PayosClient.CreateLinkResult("https://pay.payos.vn/web/123", "link_123"));

        PaymentOrder req = new PaymentOrder();
        req.setPlanCode("pro");
        req.setCycle("MONTH");

        PaymentOrder res = orderService.create(1, req);
        assertThat(res.getCode()).isEqualTo("DB2611100002");
        assertThat(res.getAmount()).isEqualTo(99000L);
        assertThat(res.getCheckoutUrl()).isEqualTo("https://pay.payos.vn/web/123");

        verify(repository, times(2)).generateNextOrderCode(fixedToday);
    }

    @Test
    @DisplayName("TC-12: Luật PLAN_ACTIVE: chỉ chặn hạ gói khi gói cao hơn còn > 3 ngày")
    void tc12_planActiveRules() {
        when(repository.generateNextOrderCode(fixedToday)).thenReturn("DB2611100001");
        when(repository.insertReturning(any())).thenAnswer(inv -> {
            PaymentOrder p = inv.getArgument(0);
            p.setId(1);
            return p;
        });
        when(payosClient.createLink(anyLong(), anyLong(), anyString(), anyString(), anyString(), anyLong(), anyString()))
                .thenReturn(new PayosClient.CreateLinkResult("http://pay", "link"));

        // 1. Pro end 30/11 mua pro -> cho phép
        Subscription subPro = new Subscription();
        subPro.setPlanId(2);
        subPro.setEndDate(LocalDate.of(2026, 11, 30));
        when(subscriptionRepository.findActiveByUserId(1, fixedToday)).thenReturn(subPro);

        PaymentOrder reqPro = new PaymentOrder();
        reqPro.setPlanCode("pro");
        reqPro.setCycle("MONTH");
        assertThat(orderService.create(1, reqPro)).isNotNull();

        // 2. Pro end 30/11 mua studio -> cho phép (nâng cấp)
        PaymentOrder reqStudio = new PaymentOrder();
        reqStudio.setPlanCode("studio");
        reqStudio.setCycle("MONTH");
        assertThat(orderService.create(1, reqStudio)).isNotNull();

        // 3. Studio end 14/11 (còn 4 ngày > 3) mua pro -> ném PLAN_ACTIVE
        Subscription subStudio4Days = new Subscription();
        subStudio4Days.setPlanId(3);
        subStudio4Days.setEndDate(LocalDate.of(2026, 11, 14));
        when(subscriptionRepository.findActiveByUserId(1, fixedToday)).thenReturn(subStudio4Days);

        assertThatThrownBy(() -> orderService.create(1, reqPro))
                .isInstanceOf(AppException.class)
                .hasMessage("Bạn đang dùng gói Studio, cao hơn gói Pro")
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.PLAN_ACTIVE);

        // 4. Studio end 13/11 (còn 3 ngày <= 3) mua pro -> cho phép
        Subscription subStudio3Days = new Subscription();
        subStudio3Days.setPlanId(3);
        subStudio3Days.setEndDate(LocalDate.of(2026, 11, 13));
        when(subscriptionRepository.findActiveByUserId(1, fixedToday)).thenReturn(subStudio3Days);

        assertThat(orderService.create(1, reqPro)).isNotNull();
    }

    @Test
    @DisplayName("TC-13: payOS lỗi khi tạo link -> đơn chuyển CANCELLED và ném PAYMENT_GATEWAY_ERROR")
    void tc13_payosErrorOnCreate() {
        when(repository.generateNextOrderCode(fixedToday)).thenReturn("DB2611100001");
        when(repository.insertReturning(any())).thenAnswer(inv -> {
            PaymentOrder p = inv.getArgument(0);
            p.setId(11);
            return p;
        });

        when(payosClient.createLink(anyLong(), anyLong(), anyString(), anyString(), anyString(), anyLong(), anyString()))
                .thenThrow(new AppException(ErrorCode.PAYMENT_GATEWAY_ERROR));

        PaymentOrder req = new PaymentOrder();
        req.setPlanCode("pro");
        req.setCycle("MONTH");

        assertThatThrownBy(() -> orderService.create(1, req))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.PAYMENT_GATEWAY_ERROR);

        verify(repository).markCancelled(11);
    }

    @Test
    @DisplayName("TC-14: Đối soát khi get: PENDING có link hỏi payOS, throttle 5s")
    void tc14_reconciliationOnGet() {
        PaymentOrder order = new PaymentOrder();
        order.setId(20);
        order.setCode("DB2611100001");
        order.setPayosOrderCode(2611100001L);
        order.setUserId(1);
        order.setStatus("PENDING");
        order.setPayosPaymentLinkId("link_1");
        order.setAmount(99000L);

        when(repository.getOrderByCode("DB2611100001")).thenReturn(order);

        // Lần 1: payOS báo PAID -> kích hoạt
        when(payosClient.getStatus(2611100001L)).thenReturn(
                new PayosClient.PaymentLinkStatus("PAID", 99000L, "REF_A", null)
        );

        orderService.get("DB2611100001", 1);
        verify(paymentActivationService).activate(eq(order), eq("REF_A"), any(), eq(fixedToday));

        // Lần 2 (ngay sau đó, trong 5s): throttle không gọi payOS lần 2
        orderService.get("DB2611100001", 1);
        verify(payosClient, times(1)).getStatus(anyLong());
    }

    @Test
    @DisplayName("TC-23: myList chuẩn hoá tham số, ẩn checkoutUrl đơn không PENDING")
    void tc23_myListNormalizesParamsAndHidesCheckoutUrl() {
        PaymentOrder pendingOrder = new PaymentOrder();
        pendingOrder.setId(1);
        pendingOrder.setCode("DB2611100001");
        pendingOrder.setStatus("PENDING");
        pendingOrder.setCheckoutUrl("https://pay.payos.vn/web/pending");

        PaymentOrder paidOrder = new PaymentOrder();
        paidOrder.setId(2);
        paidOrder.setCode("DB2611100002");
        paidOrder.setStatus("PAID");
        paidOrder.setCheckoutUrl("https://pay.payos.vn/web/paid");

        when(repository.countByUser(1)).thenReturn(2L);
        when(repository.myList(1, 0, 50)).thenReturn(new java.util.ArrayList<>(java.util.List.of(pendingOrder, paidOrder)));

        // Gọi với page = 0 (chuẩn hoá thành 1), limit = 500 (chuẩn hoá thành 50)
        Page<PaymentOrder> res = orderService.myList(1, 0, 500);

        verify(repository).myList(1, 0, 50);
        assertThat(res.getPage()).isEqualTo(1);
        assertThat(res.getTotal()).isEqualTo(2L);
        assertThat(res.getItems()).hasSize(2);

        PaymentOrder item0 = res.getItems().get(0);
        assertThat(item0.getStatus()).isEqualTo("PENDING");
        assertThat(item0.getCheckoutUrl()).isEqualTo("https://pay.payos.vn/web/pending");

        PaymentOrder item1 = res.getItems().get(1);
        assertThat(item1.getStatus()).isEqualTo("PAID");
        assertThat(item1.getCheckoutUrl()).isNull();
    }
}
