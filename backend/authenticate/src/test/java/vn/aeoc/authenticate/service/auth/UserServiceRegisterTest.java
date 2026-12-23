package vn.aeoc.authenticate.service.auth;

import com.github.benmanes.caffeine.cache.Cache;
import org.jooq.exception.DataAccessException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mindrot.jbcrypt.BCrypt;
import vn.aeoc.authenticate.repository.auth.UserRepository;
import vn.aeoc.authenticate.service.RestService;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.entity.data.mysql.auth.Role;
import vn.aeoc.entity.data.mysql.auth.User;
import vn.aeoc.entity.data.response.TokenResponse;

import java.sql.SQLIntegrityConstraintViolationException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class UserServiceRegisterTest {
    private final UserRepository userRepository = mock(UserRepository.class);
    private final PermissionService permissionService = mock(PermissionService.class);
    private final JWTService jwtService = mock(JWTService.class);
    private final RestService restService = mock(RestService.class);
    @SuppressWarnings("unchecked")
    private final Cache<String, Object> authCache = mock(Cache.class);
    private final RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
    private final RoleService roleService = mock(RoleService.class);
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

    private UserService userService;

    @BeforeEach
    void setUp() {
        reset(userRepository, permissionService, jwtService, restService, authCache, refreshTokenService, roleService);
        userService = new UserService(
                userRepository,
                permissionService,
                jwtService,
                restService,
                authCache,
                refreshTokenService,
                roleService,
                queryExecutor
        );
    }

    @Test
    void tc14_registerSuccess() {
        Role defaultRole = new Role();
        defaultRole.setId(3);
        when(roleService.getDefaultCustomerRole()).thenReturn(defaultRole);
        when(userRepository.getUserByEmail("an@x.com")).thenReturn(new User());

        when(userRepository.insertReturning(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            User saved = new User();
            saved.setId(15);
            saved.setName(u.getName());
            saved.setEmail(u.getEmail());
            saved.setRoleId(u.getRoleId());
            return saved;
        });
        when(jwtService.generateJwt(any())).thenReturn("mock.jwt.token");
        when(refreshTokenService.issue(15)).thenReturn("mock_refresh_token");

        User req = new User();
        req.setName(" An ");
        req.setEmail(" An@X.com ");
        req.setPlainPassword("matkhau123");
        req.setRoleId(1);
        req.setActive(0);
        req.setPhone("09");

        TokenResponse res = userService.register(req);

        assertThat(res).isNotNull();
        assertThat(res.getToken()).isEqualTo("mock.jwt.token");
        assertThat(res.getRefreshToken()).isEqualTo("mock_refresh_token");
        assertThat(res.getUserId()).isEqualTo(15);

        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).insertReturning(captor.capture());
        User inserted = captor.getValue();
        assertThat(inserted.getName()).isEqualTo("An");
        assertThat(inserted.getEmail()).isEqualTo("an@x.com");
        assertThat(inserted.getRoleId()).isEqualTo(3);
        assertThat(inserted.getActive()).isEqualTo(1);
        assertThat(inserted.getHasPassword()).isEqualTo(1);
        assertThat(inserted.getFirstTime()).isEqualTo(1);
        assertThat(inserted.getPhone()).isNull();
        assertThat(BCrypt.checkpw("matkhau123", inserted.getPassword())).isTrue();
    }

    @Test
    void tc15_validationOrder() {
        // (a) name "  "
        User reqA = new User();
        reqA.setName("  ");
        reqA.setEmail("valid@email.com");
        reqA.setPlainPassword("matkhau123");

        assertThatThrownBy(() -> userService.register(reqA))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.BAD_REQUEST)
                .hasMessage("Vui lòng nhập họ tên");
        verifyNoInteractions(roleService);
        verify(userRepository, never()).getUserByEmail(anyString());
        verify(userRepository, never()).insertReturning(any(User.class));

        // (b) email "abc"
        User reqB = new User();
        reqB.setName("Valid Name");
        reqB.setEmail("abc");
        reqB.setPlainPassword("matkhau123");

        assertThatThrownBy(() -> userService.register(reqB))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.BAD_REQUEST)
                .hasMessage("Email không hợp lệ");
        verifyNoInteractions(roleService);
        verify(userRepository, never()).getUserByEmail(anyString());
        verify(userRepository, never()).insertReturning(any(User.class));

        // (c) mật khẩu "1234567"
        User reqC = new User();
        reqC.setName("Valid Name");
        reqC.setEmail("valid@email.com");
        reqC.setPlainPassword("1234567");

        assertThatThrownBy(() -> userService.register(reqC))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.WEAK_PASSWORD);
        verifyNoInteractions(roleService);
        verify(userRepository, never()).getUserByEmail(anyString());
        verify(userRepository, never()).insertReturning(any(User.class));
    }

    @Test
    void tc16_emailAlreadyExists() {
        Role defaultRole = new Role();
        defaultRole.setId(3);
        when(roleService.getDefaultCustomerRole()).thenReturn(defaultRole);

        User existingUser = new User();
        existingUser.setId(7);
        when(userRepository.getUserByEmail("an@x.com")).thenReturn(existingUser);

        User req = new User();
        req.setName("An");
        req.setEmail("AN@x.com");
        req.setPlainPassword("matkhau123");

        assertThatThrownBy(() -> userService.register(req))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.EMAIL_EXISTS);

        verify(userRepository).getUserByEmail("an@x.com");
        verify(userRepository, never()).insertReturning(any(User.class));
    }

    @Test
    void tc17_noDefaultCustomerRole() {
        when(roleService.getDefaultCustomerRole()).thenReturn(null);

        User req = new User();
        req.setName("An");
        req.setEmail("an@x.com");
        req.setPlainPassword("matkhau123");

        assertThatThrownBy(() -> userService.register(req))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.REGISTRATION_DISABLED);

        verify(userRepository, never()).insertReturning(any(User.class));
    }

    @Test
    void tc18_concurrentRegistrationDuplicateKey() {
        Role defaultRole = new Role();
        defaultRole.setId(3);
        when(roleService.getDefaultCustomerRole()).thenReturn(defaultRole);
        when(userRepository.getUserByEmail("an@x.com")).thenReturn(new User());

        when(userRepository.insertReturning(any(User.class)))
                .thenThrow(new DataAccessException(
                        "Duplicate entry 'an@x.com' for key 'user_app.email'",
                        new SQLIntegrityConstraintViolationException("Duplicate entry 'an@x.com' for key 'user_app.email'")
                ));

        User req = new User();
        req.setName("An");
        req.setEmail("an@x.com");
        req.setPlainPassword("matkhau123");

        assertThatThrownBy(() -> userService.register(req))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.EMAIL_EXISTS);
    }
}
