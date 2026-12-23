package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.download.repository.DownloadLogRepository;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.repository.RecImpressionRepository;
import vn.aeoc.business.recommend.repository.UserEventRepository;
import vn.aeoc.business.recommend.stats.ImpressionRow;
import vn.aeoc.entity.data.mysql.recommend.RecommendStats;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class RecommendStatsServiceTest {

    private final ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
    private final LocalDateTime now20261112 = LocalDateTime.of(2026, 11, 12, 12, 0, 0);
    private final Clock clock = Clock.fixed(now20261112.atZone(zone).toInstant(), zone);

    private RecImpressionRepository impressionRepository;
    private UserEventRepository userEventRepository;
    private DownloadLogRepository downloadLogRepository;
    private RecommendProperties properties;
    private RecommendStatsService service;

    @BeforeEach
    void setUp() {
        impressionRepository = mock(RecImpressionRepository.class);
        userEventRepository = mock(UserEventRepository.class);
        downloadLogRepository = mock(DownloadLogRepository.class);
        properties = new RecommendProperties();
        QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
        service = new RecommendStatsService(
                impressionRepository,
                userEventRepository,
                downloadLogRepository,
                properties,
                clock,
                queryExecutor
        );
    }

    @Test
    @DisplayName("TC-05: RecommendStatsService validate + khoảng ngày")
    void tc05_statsValidateAndDateRanges() {
        when(impressionRepository.listForStats(any(), any())).thenReturn(List.of(
                new ImpressionRow(1L, "cbf-full", "PROFILE", List.of(1))
        ));

        // (a) from, to null
        RecommendStats resA = service.stats(null, null);
        LocalDateTime expFromA = LocalDateTime.of(2026, 10, 14, 0, 0, 0);
        LocalDateTime expToExA = LocalDateTime.of(2026, 11, 13, 0, 0, 0);
        verify(impressionRepository).listForStats(expFromA, expToExA);
        assertThat(resA.getFrom()).isEqualTo("2026-10-14");
        assertThat(resA.getTo()).isEqualTo("2026-11-12");

        // (b) "2026-11-01", "2026-11-12"
        reset(impressionRepository);
        when(impressionRepository.listForStats(any(), any())).thenReturn(List.of(
                new ImpressionRow(1L, "cbf-full", "PROFILE", List.of(1))
        ));
        RecommendStats resB = service.stats("2026-11-01", "2026-11-12");
        LocalDateTime expFromB = LocalDateTime.of(2026, 11, 1, 0, 0, 0);
        LocalDateTime expToExB = LocalDateTime.of(2026, 11, 13, 0, 0, 0);
        verify(impressionRepository).listForStats(expFromB, expToExB);
        assertThat(resB.getFrom()).isEqualTo("2026-11-01");
        assertThat(resB.getTo()).isEqualTo("2026-11-12");

        // (c) "2026-13-01" -> 400 "Ngày không hợp lệ", không gọi repository
        reset(impressionRepository);
        assertThatThrownBy(() -> service.stats("2026-13-01", "2026-11-12"))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Ngày không hợp lệ");
                });
        verifyNoInteractions(impressionRepository);

        // (d) "2026-02-30" -> 400 "Ngày không hợp lệ", không gọi repository
        reset(impressionRepository);
        assertThatThrownBy(() -> service.stats("2026-02-30", "2026-03-01"))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Ngày không hợp lệ");
                });
        verifyNoInteractions(impressionRepository);

        // (e) from "2026-11-12" to "2026-11-01" -> "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc"
        assertThatThrownBy(() -> service.stats("2026-11-12", "2026-11-01"))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc");
                });

        // (f) "2025-11-11" -> "2026-11-12" (367 ngày) -> "Khoảng thời gian tối đa 366 ngày"
        assertThatThrownBy(() -> service.stats("2025-11-11", "2026-11-12"))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Khoảng thời gian tối đa 366 ngày");
                });

        // (g) "2025-11-12" -> "2026-11-12" (366 ngày) -> hợp lệ; impression rỗng -> không gọi userEvent/download
        reset(impressionRepository, userEventRepository, downloadLogRepository);
        when(impressionRepository.listForStats(any(), any())).thenReturn(List.of());
        RecommendStats resG = service.stats("2025-11-12", "2026-11-12");
        assertThat(resG.getSummary().getImpressions()).isEqualTo(0L);
        verify(impressionRepository).listForStats(
                LocalDateTime.of(2025, 11, 12, 0, 0, 0),
                LocalDateTime.of(2026, 11, 13, 0, 0, 0)
        );
        verifyNoInteractions(userEventRepository);
        verifyNoInteractions(downloadLogRepository);
    }
}
