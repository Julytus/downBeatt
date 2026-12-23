package vn.aeoc.business.account.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.service.auth.RefreshTokenService;
import vn.aeoc.authenticate.service.auth.UserService;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.account.repository.UserAdminRepository;
import vn.aeoc.business.billing.service.OrderService;
import vn.aeoc.entity.data.mysql.account.ChangeRoleRequest;
import vn.aeoc.entity.data.mysql.account.UserAdminItem;
import vn.aeoc.entity.data.mysql.auth.Role;
import vn.aeoc.entity.data.mysql.auth.User;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;

class UserAdminServiceTest {

    private UserAdminRepository repository;
    private RefreshTokenService refreshTokenService;
    private UserService userService;
    private UserAdminService service;

    @BeforeEach
    void setUp() {
        repository = mock(UserAdminRepository.class);
        refreshTokenService = mock(RefreshTokenService.class);
        userService = mock(UserService.class);
        service = new UserAdminService(repository, new QueryExecutor(Runnable::run),
                refreshTokenService, userService, mock(OrderService.class));
    }

    private static User caller(int id, int isOperator) {
        User u = new User();
        u.setId(id);
        u.setIsOperator(isOperator);
        return u;
    }

    private static UserAdminItem item(int id, int isOperator) {
        UserAdminItem i = new UserAdminItem();
        i.setId(id);
        i.setName("Khách " + id);
        i.setIsOperator(isOperator);
        i.setStatus("ACTIVE");
        return i;
    }

    private static Role role(int id, int isOperator) {
        Role r = new Role();
        r.setId(id);
        r.setName("Role " + id);
        r.setIsOperator(isOperator);
        return r;
    }

    private static void assertBadRequest(Runnable action, String message) {
        assertThatThrownBy(action::run)
                .isInstanceOf(AppException.class)
                .hasMessage(message)
                .satisfies(e -> assertThat(((AppException) e).getStatusCode()).isEqualTo(400));
    }

    @Test
    @DisplayName("TC-33: Luật toàn quyền và thứ tự kiểm")
    void tc33_operatorRules() {
        when(repository.findItem(1)).thenReturn(item(1, 1));
        when(repository.findItem(57)).thenReturn(item(57, 0));
        when(repository.findRole(1)).thenReturn(role(1, 1));
        when(repository.findRole(4)).thenReturn(role(4, 0));

        // Khoá chính mình
        assertBadRequest(() -> service.lock(caller(1, 1), 1), "Không thể khoá tài khoản của chính bạn");
        // Nhân viên khoá operator
        assertBadRequest(() -> service.lock(caller(9, 0), 1),
                "Chỉ tài khoản toàn quyền mới được thao tác trên tài khoản toàn quyền");
        // Nhân viên cấp chức vụ toàn quyền
        ChangeRoleRequest grant = new ChangeRoleRequest();
        grant.setId(57);
        grant.setRoleId(1);
        assertBadRequest(() -> service.changeRole(caller(9, 0), grant),
                "Chỉ tài khoản toàn quyền mới được cấp chức vụ toàn quyền");
        verify(repository, never()).setActive(anyInt(), anyInt());
        verify(repository, never()).setRole(anyInt(), anyInt());

        // Operator đổi khách -> nhân viên
        ChangeRoleRequest ok = new ChangeRoleRequest();
        ok.setId(57);
        ok.setRoleId(4);
        service.changeRole(caller(1, 1), ok);
        verify(repository).setRole(57, 4);
        verify(userService).evictAuthUser(57);
        verify(refreshTokenService, never()).revokeAll(any());
    }

    @Test
    @DisplayName("TC-34: lock thu hồi phiên, unlock không")
    void tc34_lockRevokesUnlockDoesNot() {
        when(repository.findItem(57)).thenReturn(item(57, 0));
        service.lock(caller(1, 1), 57);
        verify(repository, times(1)).setActive(57, 0);
        verify(refreshTokenService, times(1)).revokeAll(57);
        verify(userService, times(1)).evictAuthUser(57);

        reset(refreshTokenService, userService);
        service.unlock(caller(1, 1), 57);
        verify(repository, times(1)).setActive(57, 1);
        verify(userService, times(1)).evictAuthUser(57);
        verify(refreshTokenService, never()).revokeAll(any());
    }

    @Test
    @DisplayName("TC-35: 404 trước luật")
    void tc35_notFoundBeforeRules() {
        when(repository.findItem(99)).thenReturn(null);
        assertThatThrownBy(() -> service.lock(caller(99, 0), 99))
                .isInstanceOf(AppException.class).hasMessage("Không tìm thấy tài khoản")
                .satisfies(e -> assertThat(((AppException) e).getStatusCode()).isEqualTo(404));
        ChangeRoleRequest req = new ChangeRoleRequest();
        req.setId(99);
        req.setRoleId(3);
        assertThatThrownBy(() -> service.changeRole(caller(99, 0), req))
                .isInstanceOf(AppException.class).hasMessage("Không tìm thấy tài khoản");
        verify(repository, never()).setActive(anyInt(), anyInt());
        verify(repository, never()).setRole(anyInt(), anyInt());
    }

    @Test
    @DisplayName("TC-36: changeRole validate")
    void tc36_changeRoleValidate() {
        when(repository.findItem(57)).thenReturn(item(57, 0));
        when(repository.findRole(99999)).thenReturn(null);
        ChangeRoleRequest missing = new ChangeRoleRequest();
        missing.setId(57);
        assertBadRequest(() -> service.changeRole(caller(1, 1), missing), "Vui lòng chọn chức vụ");
        ChangeRoleRequest unknown = new ChangeRoleRequest();
        unknown.setId(57);
        unknown.setRoleId(99999);
        assertBadRequest(() -> service.changeRole(caller(1, 1), unknown), "Chức vụ không tồn tại");
        verify(repository, never()).setRole(anyInt(), anyInt());
    }

    @Test
    @DisplayName("TC-37: Chuẩn hoá tham số list")
    void tc37_listNormalizesParams() {
        when(repository.findPage(any(), any(), any(), any(), anyInt(), anyInt())).thenReturn(List.of());
        when(repository.count(any(), any(), any(), any())).thenReturn(0L);
        var page = service.list("  Hà  ", null, "xyz", "abc", 0, 500);
        verify(repository).findPage(eq("Hà"), isNull(), isNull(), isNull(), eq(0), eq(100));
        assertThat(page.getPage()).isEqualTo(1);

        service.list(null, 0, "PRO", "locked", 2, null);
        verify(repository).findPage(isNull(), isNull(), eq("pro"), eq("LOCKED"), eq(10), eq(10));
        verify(repository, never()).findPage(anyString(), any(), any(), any(), eq(-1), anyInt());
    }
}
