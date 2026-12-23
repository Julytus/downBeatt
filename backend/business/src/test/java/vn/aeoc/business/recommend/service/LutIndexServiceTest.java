package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.lut.service.LutService;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.repository.LutSimilarityRepository;
import vn.aeoc.entity.data.mysql.recommend.IndexStatus;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;

class LutIndexServiceTest {

    @Test
    @DisplayName("TC-13 LutIndexService.rebuild và giữ bản cũ khi lỗi")
    void TC13_rebuildAndPreserveOldIndexOnError() {
        LutSimilarityRepository repository = mock(LutSimilarityRepository.class);
        LutService lutService = mock(LutService.class);
        SimilarityService similarityService = new SimilarityService();
        RecommendProperties properties = RecommendFixtures.defaultProperties();
        QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

        LutIndexService indexService = new LutIndexService(
                repository,
                lutService,
                similarityService,
                properties,
                queryExecutor
        );

        when(lutService.listPublishedForIndex()).thenReturn(RecommendFixtures.create3Luts());

        // (1) rebuild("test") -> replaceAll nhận 6 dòng, current().size() = 3
        indexService.rebuild("test");
        var captor = org.mockito.ArgumentCaptor.forClass(List.class);
        verify(repository).replaceAll(captor.capture());
        assertThat(captor.getValue()).hasSize(6);

        LutVectorIndex index1 = indexService.current();
        assertThat(index1).isNotNull();
        assertThat(index1.size()).isEqualTo(3);

        // (2) cho replaceAll ném RuntimeException, rebuild lần nữa -> không ném ra ngoài, current() vẫn là đúng index1
        doThrow(new RuntimeException("DB error")).when(repository).replaceAll(anyList());
        assertThatCode(() -> indexService.rebuild("test-db-error")).doesNotThrowAnyException();
        assertThat(indexService.current()).isSameAs(index1);

        // (3) cho listPublishedForIndex ném lỗi, rebuild lần nữa -> không ném ra ngoài, current() vẫn là index1
        when(lutService.listPublishedForIndex()).thenThrow(new RuntimeException("LUT fetch error"));
        assertThatCode(() -> indexService.rebuild("test-fetch-error")).doesNotThrowAnyException();
        assertThat(indexService.current()).isSameAs(index1);
    }

    @Test
    @DisplayName("TC-08: LutIndexService.status / rebuildOrThrow")
    void tc08_statusAndRebuildOrThrow() {
        LutSimilarityRepository repository = mock(LutSimilarityRepository.class);
        LutService lutService = mock(LutService.class);
        SimilarityService similarityService = new SimilarityService();
        RecommendProperties properties = RecommendFixtures.defaultProperties();
        QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        LocalDateTime fixedNow = LocalDateTime.of(2026, 11, 12, 10, 0, 0);
        Clock clock = Clock.fixed(fixedNow.atZone(zone).toInstant(), zone);

        LutIndexService indexService = new LutIndexService(
                repository,
                lutService,
                similarityService,
                properties,
                clock,
                queryExecutor
        );

        // (a) chưa dựng -> status() null
        assertThat(indexService.status()).isNull();

        // (b) rebuildOrThrow("quản trị") thành công
        when(lutService.listPublishedForIndex()).thenReturn(RecommendFixtures.create3Luts());
        IndexStatus statusB = indexService.rebuildOrThrow("quản trị");
        assertThat(statusB).isNotNull();
        assertThat(statusB.getLutCount()).isEqualTo(3);
        assertThat(statusB.getSimilarityRows()).isEqualTo(6);
        assertThat(statusB.getReason()).isEqualTo("quản trị");
        assertThat(statusB.getBuiltTime()).isEqualTo(fixedNow);
        assertThat(indexService.status()).isEqualTo(statusB);

        LutVectorIndex oldIndex = indexService.current();

        // (c) lần sau replaceAll ném lỗi qua rebuildOrThrow -> ném lỗi, current() vẫn là chỉ mục cũ, status giữ số liệu (b) + lastError + lastErrorTime
        doThrow(new RuntimeException("DB down")).when(repository).replaceAll(anyList());
        assertThatThrownBy(() -> indexService.rebuildOrThrow("quản trị"))
                .isInstanceOf(RuntimeException.class)
                .hasMessage("DB down");
        assertThat(indexService.current()).isSameAs(oldIndex);

        IndexStatus statusC = indexService.status();
        assertThat(statusC).isNotNull();
        assertThat(statusC.getLutCount()).isEqualTo(3);
        assertThat(statusC.getSimilarityRows()).isEqualTo(6);
        assertThat(statusC.getReason()).isEqualTo("quản trị");
        assertThat(statusC.getBuiltTime()).isEqualTo(fixedNow);
        assertThat(statusC.getLastError()).isEqualTo("DB down");
        assertThat(statusC.getLastErrorTime()).isEqualTo(fixedNow);

        // (d) như (c) qua rebuild("định kỳ 03:00") -> không ném, status có lastError
        doThrow(new RuntimeException("Scheduled error")).when(repository).replaceAll(anyList());
        assertThatCode(() -> indexService.rebuild("định kỳ 03:00")).doesNotThrowAnyException();
        IndexStatus statusD = indexService.status();
        assertThat(statusD).isNotNull();
        assertThat(statusD.getLastError()).isEqualTo("Scheduled error");
        assertThat(statusD.getLastErrorTime()).isEqualTo(fixedNow);
    }
}
