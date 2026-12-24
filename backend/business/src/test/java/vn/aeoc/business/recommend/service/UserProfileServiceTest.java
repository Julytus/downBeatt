package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.account.service.PreferenceService;
import vn.aeoc.business.billing.service.OrderService;
import vn.aeoc.business.collection.service.CollectionService;
import vn.aeoc.business.download.service.LutDownloadService;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class UserProfileServiceTest {

    private final EventService eventService = mock(EventService.class);
    private final CollectionService collectionService = mock(CollectionService.class);
    private final LutDownloadService downloadService = mock(LutDownloadService.class);
    private final OrderService orderService = mock(OrderService.class);
    private final PreferenceService preferenceService = mock(PreferenceService.class);
    private final LutIndexService lutIndexService = mock(LutIndexService.class);
    private final RecommendProperties properties = new RecommendProperties();
    private final Clock clock = Clock.fixed(LocalDateTime.of(2026, 11, 10, 12, 0, 0).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toInstant(), ZoneId.of("Asia/Ho_Chi_Minh"));

    private UserProfileService userProfileService;

    @BeforeEach
    void setUp() {
        reset(eventService, collectionService, downloadService, orderService, preferenceService, lutIndexService);
        userProfileService = new UserProfileService(
                eventService, collectionService, downloadService, orderService,
                preferenceService, lutIndexService, properties, clock
        );
    }

    @Test
    @DisplayName("TC-13: Cache hồ sơ")
    void tc13_profileCache() {
        LutVectorIndex ix1 = LutVectorIndex.build(RecommendFixtures.create3Luts(), properties);
        LutVectorIndex ix2 = LutVectorIndex.build(RecommendFixtures.create3Luts(), properties);

        when(lutIndexService.current()).thenReturn(ix1);
        when(eventService.signalsByUser(eq(5), any())).thenReturn(List.of(new UserSignal("VIEW", 1, null, null, 1, LocalDateTime.now(clock))));
        when(collectionService.favoriteSignals(eq(5), any())).thenReturn(List.of());
        when(downloadService.downloadSignals(eq(5), any())).thenReturn(List.of());
        when(orderService.purchaseSignals(eq(5), any())).thenReturn(List.of());
        when(preferenceService.slugs(eq(5))).thenReturn(List.of());

        // 1. profileOf(5, null) 2 lần -> nguồn được đọc 1 lần
        UserProfile p1 = userProfileService.profileOf(5, null);
        UserProfile p2 = userProfileService.profileOf(5, null);
        assertThat(p1).isSameAs(p2);
        verify(eventService, times(1)).signalsByUser(eq(5), any());

        // 2. evict(5, null) rồi gọi lại -> đọc lại nguồn
        userProfileService.evict(5, null);
        UserProfile p3 = userProfileService.profileOf(5, null);
        assertThat(p3).isNotNull();
        verify(eventService, times(2)).signalsByUser(eq(5), any());

        // 3. Đổi current() sang ix2 rồi gọi lại -> đọc lại nguồn vì chỉ mục đổi
        when(lutIndexService.current()).thenReturn(ix2);
        UserProfile p4 = userProfileService.profileOf(5, null);
        assertThat(p4.index()).isSameAs(ix2);
        verify(eventService, times(3)).signalsByUser(eq(5), any());

        // 4. Khoá ẩn danh và tài khoản tách biệt
        String anonUuid = UUID.randomUUID().toString();
        when(eventService.signalsByAnon(eq(anonUuid), any())).thenReturn(List.of(new UserSignal("VIEW", 1, null, null, 1, LocalDateTime.now(clock))));

        UserProfile pAnon = userProfileService.profileOf(0, anonUuid);
        assertThat(pAnon.strategy()).isEqualTo("PROFILE");
        verify(eventService, times(1)).signalsByAnon(eq(anonUuid), any());
        // Ẩn danh không gọi 3 nguồn còn lại và preferenceService
        verify(collectionService, times(3)).favoriteSignals(any(), any()); // chỉ 3 lần trước của userId 5
        verify(downloadService, times(3)).downloadSignals(any(), any());
        verify(orderService, times(3)).purchaseSignals(any(), any());
        verify(preferenceService, times(3)).slugs(any());
    }

    @Test
    @DisplayName("TC-12: Hồ sơ POPULAR không cache")
    void tc12_popularNotCached() {
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), properties);
        when(lutIndexService.current()).thenReturn(ix);

        String uuid = UUID.randomUUID().toString();
        // Lần 1 và 2: nguồn rỗng -> strategy POPULAR
        when(eventService.signalsByAnon(eq(uuid), any())).thenReturn(List.of());

        UserProfile p1 = userProfileService.profileOf(0, uuid);
        assertThat(p1.strategy()).isEqualTo("POPULAR");
        verify(eventService, times(1)).signalsByAnon(eq(uuid), any());

        UserProfile p2 = userProfileService.profileOf(0, uuid);
        assertThat(p2.strategy()).isEqualTo("POPULAR");
        verify(eventService, times(2)).signalsByAnon(eq(uuid), any()); // Được đọc lần 2 vì POPULAR không cache!

        // Thêm 1 VIEW vào mock rồi gọi lần 3, lần 4
        when(eventService.signalsByAnon(eq(uuid), any())).thenReturn(List.of(
                new UserSignal("VIEW", 1, null, null, 1, LocalDateTime.now(clock))
        ));

        UserProfile p3 = userProfileService.profileOf(0, uuid);
        assertThat(p3.strategy()).isEqualTo("PROFILE");
        verify(eventService, times(3)).signalsByAnon(eq(uuid), any()); // Được đọc lần 3!

        UserProfile p4 = userProfileService.profileOf(0, uuid);
        assertThat(p4.strategy()).isEqualTo("PROFILE");
        assertThat(p4).isSameAs(p3);
        verify(eventService, times(3)).signalsByAnon(eq(uuid), any()); // Lần 4 lấy từ cache, không đọc nguồn!
    }
}
