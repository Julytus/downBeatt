package vn.aeoc.authenticate.service.auth;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Expiry;
import com.github.benmanes.caffeine.cache.Ticker;
import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.config.property.AuthGuardProperties;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import static org.assertj.core.api.Assertions.*;

class LoginAttemptServiceTest {
    static class FakeTicker implements Ticker { final AtomicLong now = new AtomicLong(); public long read() { return now.get(); } void advance(Duration d) { now.addAndGet(d.toNanos()); } }
    private final FakeTicker ticker = new FakeTicker();
    private final AuthGuardProperties properties = new AuthGuardProperties();
    private final Cache<String, LoginAttemptService.Attempt> cache = Caffeine.newBuilder().ticker(ticker).maximumSize(100_000)
            .expireAfter(new Expiry<String, LoginAttemptService.Attempt>() {
                public long expireAfterCreate(String k, LoginAttemptService.Attempt v, long n) { return properties.getLoginLockDuration().toNanos(); }
                public long expireAfterUpdate(String k, LoginAttemptService.Attempt v, long n, long old) { return Math.max(0, properties.getLoginLockDuration().toNanos() - (ticker.read()-v.startedAtNanos())); }
                public long expireAfterRead(String k, LoginAttemptService.Attempt v, long n, long old) { return old; }
            }).build();
    private final LoginAttemptService service = new LoginAttemptService(cache, properties, ticker);
    @Test void TC26_locksAtThreshold() { for(int i=0;i<9;i++) service.onFailure("x"); assertThatCode(()->service.checkNotLocked("x")).doesNotThrowAnyException(); service.onFailure("x"); assertLocked("x"); }
    @Test void TC27_normalizesIdentifier() { for(int i=0;i<10;i++) service.onFailure("  A@B.vn "); assertLocked("a@b.vn"); }
    @Test void TC28_windowStartsAtFirstFailure() { service.onFailure("x"); ticker.advance(Duration.ofMinutes(14)); for(int i=0;i<9;i++) service.onFailure("x"); ticker.advance(Duration.ofSeconds(59)); assertLocked("x"); ticker.advance(Duration.ofSeconds(2)); assertThatCode(()->service.checkNotLocked("x")).doesNotThrowAnyException(); }
    @Test void TC29_successClearsCounter() { for(int i=0;i<10;i++) service.onFailure("x"); service.onSuccess("x"); assertThatCode(()->service.checkNotLocked("x")).doesNotThrowAnyException(); }
    private void assertLocked(String id) { assertThatThrownBy(()->service.checkNotLocked(id)).isInstanceOf(AppException.class).extracting(e->((AppException)e).getErrorCode()).isEqualTo(ErrorCode.LOGIN_TOO_MANY_ATTEMPTS); }
}
