package vn.aeoc.authenticate.service.auth;

import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.repository.auth.RefreshTokenRepository;
import vn.aeoc.entity.data.mysql.auth.RefreshToken;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class RefreshTokenServiceTest {
    private final RefreshTokenRepository repository = mock(RefreshTokenRepository.class);
    private final RefreshTokenService service = new RefreshTokenService(repository, new QueryExecutor(Runnable::run), Duration.ofDays(30));

    @Test void TC20_issueStoresHashOnlyAndDeletesExpired() throws Exception {
        String token = service.issue(5);
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        verify(repository).deleteExpiredByUserId(5);
        verify(repository).insert(eq(5), eq(hash), eq(30 * 24 * 60 * 60));
        assertThat(token).isNotEqualTo(hash);
    }
    @Test void TC21_consumeValidTokenDeletesRowAndReturnsUser() {
        RefreshToken row = new RefreshToken(); row.setId(9L); row.setUserId(5);
        when(repository.findValidByHash(anyString())).thenReturn(row); when(repository.delete(9L)).thenReturn(1);
        assertThat(service.consume("valid")).isEqualTo(5); verify(repository).delete(9L);
    }
    @Test void TC22_consumeLosesRotationRace() {
        RefreshToken row = new RefreshToken(); row.setId(9L); row.setUserId(5);
        when(repository.findValidByHash(anyString())).thenReturn(row); when(repository.delete(9L)).thenReturn(0);
        assertInvalid(() -> service.consume("valid"));
    }
    @Test void TC23_consumeMissingOrExpiredIsInvalid() { when(repository.findValidByHash(anyString())).thenReturn(null); assertInvalid(() -> service.consume("absent")); }
    @Test void TC24_consumeBlankDoesNotCallRepository() { assertInvalid(() -> service.consume(null)); assertInvalid(() -> service.consume("  ")); verifyNoInteractions(repository); }
    @Test void TC25_revokeAllDeletesOnlyForNonNullUser() { service.revokeAll(5); service.revokeAll(null); verify(repository, times(1)).deleteByUserId(5); }
    private static void assertInvalid(Runnable action) { assertThatThrownBy(action::run).isInstanceOf(AppException.class).extracting(e -> ((AppException)e).getErrorCode()).isEqualTo(ErrorCode.REFRESH_TOKEN_INVALID); }
}
