package vn.aeoc.business.account.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.account.event.UserSignalChangedEvent;
import vn.aeoc.business.account.repository.UserPreferenceRepository;
import vn.aeoc.business.lut.service.LutCategoryService;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.entity.data.mysql.account.UserPreference;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class PreferenceServiceTest {

    private final UserPreferenceRepository repository = mock(UserPreferenceRepository.class);
    private final LutCategoryService lutCategoryService = mock(LutCategoryService.class);
    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);
    private final RecommendProperties properties = new RecommendProperties();
    private final Clock clock = Clock.fixed(LocalDateTime.of(2026, 11, 10, 12, 0, 0).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toInstant(), ZoneId.of("Asia/Ho_Chi_Minh"));
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

    private PreferenceService service;

    @BeforeEach
    void setUp() {
        reset(repository, lutCategoryService, publisher);
        service = new PreferenceService(repository, lutCategoryService, properties, publisher, clock, queryExecutor);
    }

    @Test
    @DisplayName("TC-12: PreferenceService.save")
    void tc12_saveRules() {
        LocalDateTime now = LocalDateTime.now(clock);

        // (a) categorySlugs null -> PREFERENCE_INVALID, không deleteByUser, không phát sự kiện
        UserPreference pNull = new UserPreference();
        assertThatThrownBy(() -> service.save(1, pNull, now))
                .isInstanceOf(AppException.class)
                .hasMessage("Lựa chọn không hợp lệ")
                .extracting("errorCode").isEqualTo(ErrorCode.PREFERENCE_INVALID);
        verify(repository, never()).deleteByUser(any());
        verify(publisher, never()).publishEvent(any());

        // (b) có slug không trong map -> PREFERENCE_INVALID
        when(lutCategoryService.activeIdsBySlugs(any())).thenReturn(Map.of("am-ap", 1));
        UserPreference pInvalidSlug = new UserPreference(List.of("am-ap", "khong-ton-tai"));
        assertThatThrownBy(() -> service.save(1, pInvalidSlug, now))
                .isInstanceOf(AppException.class)
                .hasMessage("Lựa chọn không hợp lệ")
                .extracting("errorCode").isEqualTo(ErrorCode.PREFERENCE_INVALID);
        verify(repository, never()).deleteByUser(any());
        verify(publisher, never()).publishEvent(any());

        // (c) 13 slug khác nhau hợp lệ -> PREFERENCE_INVALID (> 12)
        List<String> slugs13 = new ArrayList<>();
        Map<String, Integer> map13 = new HashMap<>();
        for (int i = 1; i <= 13; i++) {
            slugs13.add("cat-" + i);
            map13.put("cat-" + i, i);
        }
        when(lutCategoryService.activeIdsBySlugs(any())).thenReturn(map13);
        UserPreference p13 = new UserPreference(slugs13);
        assertThatThrownBy(() -> service.save(1, p13, now))
                .isInstanceOf(AppException.class)
                .hasMessage("Lựa chọn không hợp lệ")
                .extracting("errorCode").isEqualTo(ErrorCode.PREFERENCE_INVALID);
        verify(repository, never()).deleteByUser(any());
        verify(publisher, never()).publishEvent(any());

        // (d) [" Am-Ap ", "am-ap", "lanh", ""] -> insertAll với 2 id (am-ap, lanh), phát 1 sự kiện
        reset(repository, publisher);
        when(lutCategoryService.activeIdsBySlugs(any())).thenReturn(Map.of("am-ap", 10, "lanh", 20));
        when(repository.slugsByUser(1)).thenReturn(List.of("am-ap", "lanh"));

        UserPreference pDup = new UserPreference(List.of(" Am-Ap ", "am-ap", "lanh", ""));
        UserPreference savedD = service.save(1, pDup, now);

        verify(repository).deleteByUser(1);
        ArgumentCaptor<Collection<Integer>> captorIds = ArgumentCaptor.forClass(Collection.class);
        verify(repository).insertAll(eq(1), captorIds.capture(), eq(now));
        assertThat(captorIds.getValue()).containsExactlyInAnyOrder(10, 20);
        verify(publisher, times(1)).publishEvent(any(UserSignalChangedEvent.class));
        assertThat(savedD.getCategorySlugs()).containsExactly("am-ap", "lanh");

        // (e) [] -> deleteByUser, không insert, phát 1 sự kiện
        reset(repository, publisher);
        when(lutCategoryService.activeIdsBySlugs(any())).thenReturn(Map.of());
        when(repository.slugsByUser(1)).thenReturn(List.of());

        UserPreference pEmpty = new UserPreference(List.of());
        UserPreference savedE = service.save(1, pEmpty, now);

        verify(repository).deleteByUser(1);
        verify(repository, never()).insertAll(any(), any(), any());
        verify(publisher, times(1)).publishEvent(any(UserSignalChangedEvent.class));
        assertThat(savedE.getCategorySlugs()).isEmpty();
    }
}
