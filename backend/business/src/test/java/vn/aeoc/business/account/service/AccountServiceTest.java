package vn.aeoc.business.account.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.service.auth.UserService;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.business.billing.service.PlanService;
import vn.aeoc.business.billing.service.SubscriptionService;
import vn.aeoc.entity.data.mysql.auth.User;
import vn.aeoc.entity.data.mysql.billing.Plan;
import vn.aeoc.entity.data.mysql.billing.Subscription;
import vn.aeoc.entity.data.response.TokenResponse;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class AccountServiceTest {
    private final UserService userService = mock(UserService.class);
    private final SubscriptionService subscriptionService = mock(SubscriptionService.class);
    private final PlanService planService = mock(PlanService.class);
    private AccountService accountService;

    @BeforeEach
    void setUp() {
        reset(userService, subscriptionService, planService);
        accountService = new AccountService(userService, subscriptionService, planService);
    }

    @Test
    void tc19_accountServiceMe() {
        // Case 1: me(15) với user đủ field, không có subscription -> free
        User fullUser = new User();
        fullUser.setId(15);
        fullUser.setName("Nguyen Van A");
        fullUser.setEmail("a@example.com");
        fullUser.setRoleId(2);
        fullUser.setRoleName("Khách hàng");
        fullUser.setIsOperator(0);
        fullUser.setActive(1);
        fullUser.setPhone("0900000000");
        fullUser.setPassword("hashed_pwd");
        fullUser.setHasPassword(1);
        when(userService.getUserById(15)).thenReturn(fullUser);
        when(subscriptionService.findActiveByUserId(eq(15), any(LocalDate.class))).thenReturn(null);

        User me = accountService.me(15);
        assertThat(me).isNotNull();
        assertThat(me.getId()).isEqualTo(15);
        assertThat(me.getName()).isEqualTo("Nguyen Van A");
        assertThat(me.getEmail()).isEqualTo("a@example.com");
        assertThat(me.getPlan()).isEqualTo("free");
        // Các field khác phải null
        assertThat(me.getRoleId()).isNull();
        assertThat(me.getRoleName()).isNull();
        assertThat(me.getIsOperator()).isNull();
        assertThat(me.getActive()).isNull();
        assertThat(me.getPhone()).isNull();
        assertThat(me.getPassword()).isNull();
        assertThat(me.getHasPassword()).isNull();
        assertThat(me.getPlanExpiresAt()).isNull();
        assertThat(me.getPlanAutoRenew()).isNull();

        // Case 1b: có subscription active pro
        Subscription sub = new Subscription();
        sub.setPlanId(2);
        sub.setEndDate(LocalDate.of(2027, 11, 10));
        sub.setAutoRenew(1);
        when(subscriptionService.findActiveByUserId(eq(15), any(LocalDate.class))).thenReturn(sub);
        Plan proPlan = new Plan();
        proPlan.setId(2);
        proPlan.setCode("pro");
        proPlan.setName("Pro");
        when(planService.getById(2)).thenReturn(proPlan);

        User mePro = accountService.me(15);
        assertThat(mePro.getPlan()).isEqualTo("pro");
        assertThat(mePro.getPlanExpiresAt()).isEqualTo(LocalDate.of(2027, 11, 10));
        assertThat(mePro.getPlanAutoRenew()).isEqualTo(1);

        // Case 2: user id null
        when(userService.getUserById(99)).thenReturn(new User()); // id == null
        assertThatThrownBy(() -> accountService.me(99))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LOGIN);

        // Case 3: active != 1
        User lockedUser = new User();
        lockedUser.setId(20);
        lockedUser.setName("Locked User");
        lockedUser.setActive(0);
        when(userService.getUserById(20)).thenReturn(lockedUser);
        assertThatThrownBy(() -> accountService.me(20))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LOCK_ACCOUNT);
    }

    @Test
    void tc19_registerDelegatesToUserService() {
        User req = new User();
        req.setName("Test");
        TokenResponse expected = new TokenResponse("token", "refresh", 1);
        when(userService.register(req)).thenReturn(expected);

        TokenResponse actual = accountService.register(req);
        assertThat(actual).isSameAs(expected);
        verify(userService).register(req);
    }
}
