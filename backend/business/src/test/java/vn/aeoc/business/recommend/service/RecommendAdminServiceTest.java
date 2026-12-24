package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.business.lut.service.LutColorFeatureService;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.repository.RecommendCustomerRepository;
import vn.aeoc.business.recommend.stats.StatsCalculator;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.recommend.CustomerOption;
import vn.aeoc.entity.data.mysql.recommend.IndexStatus;
import vn.aeoc.entity.data.mysql.recommend.RebuildResult;
import vn.aeoc.entity.data.mysql.recommend.RecommendConfig;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.offset;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;

class RecommendAdminServiceTest {

    private RecommendProperties properties;
    private LutIndexService lutIndexService;
    private LutRepository lutRepository;
    private LutColorFeatureService lutColorFeatureService;
    private RecommendCustomerRepository customerRepository;
    private RecommendAdminService service;

    @BeforeEach
    void setUp() {
        properties = new RecommendProperties();
        lutIndexService = mock(LutIndexService.class);
        lutRepository = mock(LutRepository.class);
        lutColorFeatureService = mock(LutColorFeatureService.class);
        customerRepository = mock(RecommendCustomerRepository.class);
        service = new RecommendAdminService(properties, lutIndexService, lutRepository, lutColorFeatureService, customerRepository);
    }

    @Test
    @DisplayName("TC-01: RecommendAdminService.config")
    void tc01_config() {
        LocalDateTime builtTime = LocalDateTime.of(2026, 11, 12, 9, 0, 4);
        IndexStatus status = IndexStatus.builder()
                .lutCount(36)
                .similarityRows(1800)
                .builtTime(builtTime)
                .elapsedMs(412L)
                .reason("khởi động")
                .build();
        when(lutIndexService.status()).thenReturn(status);

        RecommendConfig config = service.config();

        assertThat(config.getVariant()).isEqualTo("cbf-full");

        List<String> expectedWeightKeys = List.of("tag", "color", "category", "style", "text", "creator");
        assertThat(config.getWeights().keySet()).containsExactlyElementsOf(expectedWeightKeys);
        assertThat(config.getNormalizedWeights().keySet()).containsExactlyElementsOf(expectedWeightKeys);

        double normSum = config.getNormalizedWeights().values().stream().mapToDouble(Double::doubleValue).sum();
        assertThat(normSum).isCloseTo(1.0, offset(1e-4));

        // Đổi weights.tag = 0.6 -> normalizedWeights.tag = round4(0.6 / 1.3)
        properties.getWeights().setTag(0.6);
        RecommendConfig configModified = service.config();
        double expectedNormTag = StatsCalculator.round4(0.6 / (0.6 + 0.25 + 0.15 + 0.15 + 0.10 + 0.05));
        assertThat(configModified.getNormalizedWeights().get("tag")).isEqualTo(expectedNormTag);

        // Reset tag
        properties.getWeights().setTag(0.30);

        List<String> expectedEventKeys = List.of("VIEW", "PREVIEW", "SEARCH", "FILTER_STYLE", "FAVORITE", "DOWNLOAD", "PURCHASE", "DISMISS");
        assertThat(config.getEventWeights().keySet()).containsExactlyElementsOf(expectedEventKeys);
        assertThat(config.getEventWeights().get("DISMISS")).isEqualTo(-4.0);

        List<String> expectedParamKeys = List.of(
                "similarity-top", "half-life-days", "history-days", "history-max-pairs",
                "cold-start-k", "mmr-lambda", "candidate-top", "premium-max-ratio",
                "related-personal-ratio", "popular-days", "for-you-limit", "for-you-max-limit",
                "event-dedup-minutes", "profile-cache-minutes", "preference-max",
                "stats-download-window-minutes", "stats-max-days",
                "rebuild-cron", "event-cleanup-cron"
        );
        assertThat(config.getParams().keySet()).containsExactlyElementsOf(expectedParamKeys);
        assertThat(config.getParams().get("mmr-lambda")).isEqualTo(0.7);
        assertThat(config.getParams().get("rebuild-cron")).isEqualTo("0 0 3 * * *");
        assertThat(config.getIndex().getLutCount()).isEqualTo(36);

        // Status null -> không có index
        when(lutIndexService.status()).thenReturn(null);
        assertThat(service.config().getIndex()).isNull();

        // Status có lastError
        IndexStatus errStatus = IndexStatus.builder()
                .lastError("DB connection failed")
                .lastErrorTime(builtTime)
                .build();
        when(lutIndexService.status()).thenReturn(errStatus);
        assertThat(service.config().getIndex().getLastError()).isEqualTo("DB connection failed");
    }

    @Test
    @DisplayName("TC-02: RecommendAdminService.rebuild")
    void tc02_rebuild() {
        IndexStatus mockStatus = IndexStatus.builder()
                .lutCount(36)
                .similarityRows(1800)
                .elapsedMs(523L)
                .builtTime(LocalDateTime.of(2026, 11, 12, 10, 15, 3))
                .reason("quản trị")
                .build();
        when(lutIndexService.rebuildOrThrow("quản trị")).thenReturn(mockStatus);

        // (a) missingIds rỗng
        when(lutRepository.idsMissingFeature()).thenReturn(List.of());
        RebuildResult resA = service.rebuild();
        verify(lutColorFeatureService, never()).recompute(any());
        assertThat(resA.getFeatureMissing()).isEqualTo(0);
        assertThat(resA.getFeatureComputed()).isEqualTo(0);
        assertThat(resA.getFeatureFailed()).isEmpty();
        assertThat(resA.getLutCount()).isEqualTo(36);
        assertThat(resA.getSimilarityRows()).isEqualTo(1800);
        assertThat(resA.getReason()).isEqualTo("quản trị");
        verify(lutIndexService, times(1)).rebuildOrThrow("quản trị");

        // (b) missingIds = [3, 4]
        reset(lutIndexService, lutColorFeatureService);
        when(lutIndexService.rebuildOrThrow("quản trị")).thenReturn(mockStatus);
        when(lutRepository.idsMissingFeature()).thenReturn(List.of(3, 4));

        Lut lut3 = new Lut();
        lut3.setId(3);
        lut3.setTitle("LUT 3");
        lut3.setFeatureError(null);

        Lut lut4 = new Lut();
        lut4.setId(4);
        lut4.setTitle("Thử Nghiệm Nháp");
        lut4.setFeatureError("Không đọc được file .cube");

        when(lutColorFeatureService.recompute(List.of(3, 4))).thenReturn(List.of(lut3, lut4));

        RebuildResult resB = service.rebuild();
        verify(lutColorFeatureService, times(1)).recompute(List.of(3, 4));
        assertThat(resB.getFeatureMissing()).isEqualTo(2);
        assertThat(resB.getFeatureComputed()).isEqualTo(1);
        assertThat(resB.getFeatureFailed()).hasSize(1);
        assertThat(resB.getFeatureFailed().get(0).getId()).isEqualTo(4);
        assertThat(resB.getFeatureFailed().get(0).getTitle()).isEqualTo("Thử Nghiệm Nháp");
        assertThat(resB.getFeatureFailed().get(0).getError()).isEqualTo("Không đọc được file .cube");

        // (c) rebuildOrThrow ném RuntimeException
        when(lutIndexService.rebuildOrThrow("quản trị")).thenThrow(new RuntimeException("Build error"));
        assertThatThrownBy(() -> service.rebuild())
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.INTERNAL_ERROR);
                    assertThat(ae.getMessage()).isEqualTo("Không dựng được chỉ mục gợi ý");
                });
    }

    @Test
    @DisplayName("TC-09: RecommendAdminService.customers")
    void tc09_customers() {
        when(customerRepository.search(any(), anyInt())).thenReturn(List.of(
                CustomerOption.builder().id(1).name("Minh").email("minh@test.local").build()
        ));

        // keyword null
        service.customers(null, null);
        verify(customerRepository).search(null, 10);

        // keyword "  ", limit 0
        service.customers("  ", 0);
        verify(customerRepository, times(2)).search(null, 10);

        // keyword " Minh ", limit 5
        service.customers(" Minh ", 5);
        verify(customerRepository).search("Minh", 5);

        // keyword "Minh", limit 50 -> clamped to 20
        service.customers("Minh", 50);
        verify(customerRepository).search("Minh", 20);
    }
}
