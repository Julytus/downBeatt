package vn.aeoc.authenticate.config.security.filter;

import io.jsonwebtoken.security.SignatureException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.beans.factory.ObjectProvider;
import vn.aeoc.authenticate.config.security.principal.impl.SimplePrincipal;
import vn.aeoc.authenticate.service.auth.JWTService;
import vn.aeoc.authenticate.service.auth.UserService;
import vn.aeoc.entity.data.mysql.auth.User;

import java.security.Principal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class JwtAuthenticationFilterTest {

    @Test
    void TC50_publicAllowlistIsNarrow() throws Exception {
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(mock(JWTService.class), noUserService());
        var chain = mock(FilterChain.class);
        for (String path : new String[]{"/lut/public/list", "/lut-category/public/get", "/public/x"}) {
            MockHttpServletRequest req = request(path);
            filter.doFilter(req, new MockHttpServletResponse(), chain);
        }
        verify(chain, times(3)).doFilter(any(), any());
        for (String path : new String[]{"/lut/download", "/lut/publicx/list", "/a/b/public/c"}) {
            MockHttpServletRequest req = request(path);
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertThat(res.getStatus()).isEqualTo(401);
        }
        verify(chain, times(3)).doFilter(any(), any());
    }

    @Test
    @DisplayName("TC-15: Token tuỳ chọn ở đường dẫn công khai")
    void tc15_optionalTokenOnPublicPath() throws Exception {
        JWTService jwtService = mock(JWTService.class);
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(jwtService, noUserService());

        Principal mockPrincipal = mock(Principal.class);
        when(jwtService.isTokenExpired("valid")).thenReturn(false);
        when(jwtService.extractPrincipal(eq("valid"), any())).thenReturn(mockPrincipal);

        when(jwtService.isTokenExpired("expired")).thenReturn(true);

        when(jwtService.isTokenExpired("bad_sig")).thenReturn(false);
        when(jwtService.extractPrincipal(eq("bad_sig"), any())).thenThrow(new SignatureException("Invalid signature"));

        // (a) /recommend/public/event + token hợp lệ -> chain nhận request có getUserPrincipal() != null
        {
            MockHttpServletRequest req = request("/recommend/public/event");
            req.setMethod("POST");
            req.addHeader("Authorization", "Bearer valid");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);

            filter.doFilter(req, res, chain);

            ArgumentCaptor<ServletRequest> captor = ArgumentCaptor.forClass(ServletRequest.class);
            verify(chain, times(1)).doFilter(captor.capture(), any(ServletResponse.class));
            HttpServletRequest forwarded = (HttpServletRequest) captor.getValue();
            assertThat(forwarded.getUserPrincipal()).isNotNull();
            assertThat(res.getStatus()).isEqualTo(200);
        }

        // (b) Cùng đường dẫn + token hết hạn -> chain được gọi, principal null, không ghi response lỗi
        {
            MockHttpServletRequest req = request("/recommend/public/event");
            req.setMethod("POST");
            req.addHeader("Authorization", "Bearer expired");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);

            filter.doFilter(req, res, chain);

            ArgumentCaptor<ServletRequest> captor = ArgumentCaptor.forClass(ServletRequest.class);
            verify(chain, times(1)).doFilter(captor.capture(), any(ServletResponse.class));
            HttpServletRequest forwarded = (HttpServletRequest) captor.getValue();
            assertThat(forwarded.getUserPrincipal()).isNull();
            assertThat(res.getStatus()).isEqualTo(200);
        }

        // (c) Cùng đường dẫn + token sai chữ ký -> chain được gọi, principal null, không ghi response lỗi
        {
            MockHttpServletRequest req = request("/recommend/public/event");
            req.setMethod("POST");
            req.addHeader("Authorization", "Bearer bad_sig");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);

            filter.doFilter(req, res, chain);

            ArgumentCaptor<ServletRequest> captor = ArgumentCaptor.forClass(ServletRequest.class);
            verify(chain, times(1)).doFilter(captor.capture(), any(ServletResponse.class));
            HttpServletRequest forwarded = (HttpServletRequest) captor.getValue();
            assertThat(forwarded.getUserPrincipal()).isNull();
            assertThat(res.getStatus()).isEqualTo(200);
        }

        // (d) Cùng đường dẫn, không token -> chain được gọi, principal null, không ghi response lỗi
        {
            MockHttpServletRequest req = request("/recommend/public/event");
            req.setMethod("POST");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);

            filter.doFilter(req, res, chain);

            ArgumentCaptor<ServletRequest> captor = ArgumentCaptor.forClass(ServletRequest.class);
            verify(chain, times(1)).doFilter(captor.capture(), any(ServletResponse.class));
            HttpServletRequest forwarded = (HttpServletRequest) captor.getValue();
            assertThat(forwarded.getUserPrincipal()).isNull();
            assertThat(res.getStatus()).isEqualTo(200);
        }

        // (e) /recommend/merge-anon không token -> 401 như cũ, chain không được gọi
        {
            MockHttpServletRequest req = request("/recommend/merge-anon");
            req.setMethod("POST");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);

            filter.doFilter(req, res, chain);

            verify(chain, never()).doFilter(any(), any());
            assertThat(res.getStatus()).isEqualTo(401);
        }
    }

    private MockHttpServletRequest request(String path) {
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api" + path);
        req.setContextPath("/api");
        return req;
    }

    @Test
    @DisplayName("TC-38: Filter chặn tài khoản bị khoá")
    void tc38_lockedAccountIsRejected() throws Exception {
        JWTService jwtService = mock(JWTService.class);
        UserService userService = mock(UserService.class);
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(jwtService, providerOf(userService));
        Principal principal = SimplePrincipal.builder().id(57).build();
        when(jwtService.isTokenExpired("tok")).thenReturn(false);
        when(jwtService.extractPrincipal(eq("tok"), any())).thenReturn(principal);

        User locked = new User();
        locked.setId(57);
        locked.setActive(0);
        when(userService.getUserById(57)).thenReturn(locked);
        {
            MockHttpServletRequest req = request("/account/me");
            req.addHeader("Authorization", "Bearer tok");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);
            filter.doFilter(req, res, chain);
            verify(chain, never()).doFilter(any(), any());
            assertThat(res.getStatus()).isEqualTo(401);
            assertThat(res.getContentAsString()).contains("\"errorCode\":\"ACCOUNT_LOCKED\"");
        }

        User active = new User();
        active.setId(57);
        active.setActive(1);
        when(userService.getUserById(57)).thenReturn(active);
        {
            MockHttpServletRequest req = request("/account/me");
            req.addHeader("Authorization", "Bearer tok");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = mock(FilterChain.class);
            filter.doFilter(req, res, chain);
            verify(chain, times(1)).doFilter(any(), any());
            assertThat(res.getStatus()).isEqualTo(200);
        }
    }

    @SuppressWarnings("unchecked")
    private static ObjectProvider<UserService> providerOf(UserService userService) {
        ObjectProvider<UserService> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(userService);
        return provider;
    }

    private static ObjectProvider<UserService> noUserService() {
        return providerOf(null);
    }
}
