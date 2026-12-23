package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.account.event.UserSignalChangedEvent;
import vn.aeoc.business.lut.service.LutService;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.repository.UserEventRepository;
import vn.aeoc.entity.data.mysql.recommend.UserEvent;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class EventServiceTest {

    private final UserEventRepository repository = mock(UserEventRepository.class);
    private final LutService lutService = mock(LutService.class);
    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);
    private final RecommendProperties properties = new RecommendProperties();
    private final Clock clock = Clock.fixed(LocalDateTime.of(2026, 11, 10, 12, 0, 0).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toInstant(), ZoneId.of("Asia/Ho_Chi_Minh"));
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

    private EventService eventService;

    @BeforeEach
    void setUp() {
        reset(repository, lutService, publisher);
        eventService = new EventService(repository, lutService, properties, publisher, clock, queryExecutor);
    }

    @Test
    @DisplayName("TC-10: EventService.record")
    void tc10_recordRules() {
        LocalDateTime now = LocalDateTime.now(clock);
        String validUuid = UUID.randomUUID().toString();

        when(lutService.isPublished(1)).thenReturn(true);
        when(lutService.isPublished(2)).thenReturn(false);
        when(lutService.existsPublishedStyle("lanh")).thenReturn(true);
        when(lutService.existsPublishedStyle("khong-co")).thenReturn(false);
        when(repository.existsRecent(any(), any(), any(), any(), any(), any())).thenReturn(false);

        // 1. type "BUY" -> false, no insert
        UserEvent eBuy = new UserEvent();
        eBuy.setAnonId(validUuid);
        eBuy.setEventType("BUY");
        assertThat(eventService.record(null, eBuy, now)).isFalse();
        verify(repository, never()).insert(any());

        // 2. type "view" (lowercase) -> false
        UserEvent eViewLower = new UserEvent();
        eViewLower.setAnonId(validUuid);
        eViewLower.setEventType("view");
        eViewLower.setLutId(1);
        assertThat(eventService.record(null, eViewLower, now)).isFalse();

        // 3. type "DISMISS" -> false
        UserEvent eDismiss = new UserEvent();
        eDismiss.setAnonId(validUuid);
        eDismiss.setEventType("DISMISS");
        eDismiss.setLutId(1);
        assertThat(eventService.record(null, eDismiss, now)).isFalse();

        // 4. VIEW không lutId -> false
        UserEvent eViewNoLut = new UserEvent();
        eViewNoLut.setAnonId(validUuid);
        eViewNoLut.setEventType("VIEW");
        assertThat(eventService.record(null, eViewNoLut, now)).isFalse();

        // 5. VIEW LUT isPublished = false -> false
        UserEvent eViewUnpub = new UserEvent();
        eViewUnpub.setAnonId(validUuid);
        eViewUnpub.setEventType("VIEW");
        eViewUnpub.setLutId(2);
        assertThat(eventService.record(null, eViewUnpub, now)).isFalse();

        // 6. Ẩn danh anonId "abc" -> false
        UserEvent eAnonInvalid = new UserEvent();
        eAnonInvalid.setAnonId("abc");
        eAnonInvalid.setEventType("VIEW");
        eAnonInvalid.setLutId(1);
        assertThat(eventService.record(null, eAnonInvalid, now)).isFalse();

        // 7. SEARCH "  Hoàng   HÔN  " -> true, value lưu "hoàng hôn"
        UserEvent eSearch1 = new UserEvent();
        eSearch1.setAnonId(validUuid);
        eSearch1.setEventType("SEARCH");
        eSearch1.setValue("  Hoàng   HÔN  ");
        assertThat(eventService.record(null, eSearch1, now)).isTrue();
        ArgumentCaptor<UserEvent> captor1 = ArgumentCaptor.forClass(UserEvent.class);
        verify(repository).insert(captor1.capture());
        assertThat(captor1.getValue().getValue()).isEqualTo("hoàng hôn");
        assertThat(captor1.getValue().getLutId()).isNull();

        // 8. SEARCH 150 ký tự -> đúng 100 ký tự
        reset(repository);
        when(repository.existsRecent(any(), any(), any(), any(), any(), any())).thenReturn(false);
        String long150 = "a".repeat(150);
        UserEvent eSearchLong = new UserEvent();
        eSearchLong.setAnonId(validUuid);
        eSearchLong.setEventType("SEARCH");
        eSearchLong.setValue(long150);
        assertThat(eventService.record(null, eSearchLong, now)).isTrue();
        ArgumentCaptor<UserEvent> captor2 = ArgumentCaptor.forClass(UserEvent.class);
        verify(repository).insert(captor2.capture());
        assertThat(captor2.getValue().getValue()).hasSize(100);

        // 9. SEARCH "   " -> false
        UserEvent eSearchEmpty = new UserEvent();
        eSearchEmpty.setAnonId(validUuid);
        eSearchEmpty.setEventType("SEARCH");
        eSearchEmpty.setValue("   ");
        assertThat(eventService.record(null, eSearchEmpty, now)).isFalse();

        // 10. FILTER_STYLE "khong-co" -> false
        UserEvent eFilterInvalid = new UserEvent();
        eFilterInvalid.setAnonId(validUuid);
        eFilterInvalid.setEventType("FILTER_STYLE");
        eFilterInvalid.setValue("khong-co");
        assertThat(eventService.record(null, eFilterInvalid, now)).isFalse();

        // 11. VIEW hợp lệ khi existsRecent = true -> false
        reset(repository);
        when(repository.existsRecent(any(), any(), any(), any(), any(), any())).thenReturn(true);
        UserEvent eViewDedup = new UserEvent();
        eViewDedup.setAnonId(validUuid);
        eViewDedup.setEventType("VIEW");
        eViewDedup.setLutId(1);
        assertThat(eventService.record(null, eViewDedup, now)).isFalse();
        verify(repository, never()).insert(any());

        // 12. VIEW hợp lệ có token (userId 5) + anonId chữ hoa -> lưu userId 5, anonId chữ thường
        // 13. body có id 99, createdTime 2000-01-01 -> inserted entity có id null, createdTime = now
        reset(repository);
        when(repository.existsRecent(any(), any(), any(), any(), any(), any())).thenReturn(false);
        UserEvent eAuth = new UserEvent();
        eAuth.setId(99L);
        eAuth.setCreatedTime(LocalDateTime.of(2000, 1, 1, 0, 0));
        eAuth.setAnonId(validUuid.toUpperCase());
        eAuth.setEventType("VIEW");
        eAuth.setLutId(1);
        assertThat(eventService.record(5, eAuth, now)).isTrue();

        ArgumentCaptor<UserEvent> captorAuth = ArgumentCaptor.forClass(UserEvent.class);
        verify(repository).insert(captorAuth.capture());
        UserEvent inserted = captorAuth.getValue();
        assertThat(inserted.getId()).isNull();
        assertThat(inserted.getUserId()).isEqualTo(5);
        assertThat(inserted.getAnonId()).isEqualTo(validUuid.toLowerCase());
        assertThat(inserted.getCreatedTime()).isEqualTo(now);

        // 14. Check existsRecent called with since = now - 30 minutes
        verify(repository).existsRecent(eq(5), eq(validUuid.toLowerCase()), eq("VIEW"), eq(1), isNull(), eq(now.minusMinutes(30)));
    }

    @Test
    @DisplayName("TC-11: merge / clear / cleanup")
    void tc11_mergeClearCleanup() {
        LocalDateTime now = LocalDateTime.now(clock);
        String validUuid = UUID.randomUUID().toString();

        // mergeAnon(5, "abc") -> 0, không UPDATE, không phát sự kiện
        assertThat(eventService.mergeAnon(5, "abc")).isEqualTo(0);
        verify(repository, never()).mergeAnon(any(), any());
        verify(publisher, never()).publishEvent(any());

        // mergeAnon(5, uuid) (repo trả 3) -> 3 và phát 1 UserSignalChangedEvent(5, uuid, …)
        when(repository.mergeAnon(5, validUuid.toLowerCase())).thenReturn(3);
        assertThat(eventService.mergeAnon(5, validUuid)).isEqualTo(3);
        verify(repository).mergeAnon(5, validUuid.toLowerCase());
        ArgumentCaptor<UserSignalChangedEvent> captor1 = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher).publishEvent(captor1.capture());
        assertThat(captor1.getValue().userId()).isEqualTo(5);
        assertThat(captor1.getValue().anonId()).isEqualTo(validUuid.toLowerCase());

        // clearHistory(5, null) -> chỉ deleteByUser
        reset(repository, publisher);
        when(repository.deleteByUser(5)).thenReturn(2);
        assertThat(eventService.clearHistory(5, null)).isEqualTo(2);
        verify(repository).deleteByUser(5);
        verify(repository, never()).deleteAnon(any());
        verify(publisher).publishEvent(any(UserSignalChangedEvent.class));

        // clearHistory(5, uuid) (repo trả 2 và 1) -> 3 (cộng hai lần xoá)
        reset(repository, publisher);
        when(repository.deleteByUser(5)).thenReturn(2);
        when(repository.deleteAnon(validUuid.toLowerCase())).thenReturn(1);
        assertThat(eventService.clearHistory(5, validUuid)).isEqualTo(3);
        verify(repository).deleteByUser(5);
        verify(repository).deleteAnon(validUuid.toLowerCase());
        ArgumentCaptor<UserSignalChangedEvent> captor2 = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher).publishEvent(captor2.capture());
        assertThat(captor2.getValue().userId()).isEqualTo(5);
        assertThat(captor2.getValue().anonId()).isEqualTo(validUuid.toLowerCase());

        // cleanup(now) -> deleteOlderThan(now - 180 ngày)
        reset(repository);
        eventService.cleanup(now);
        verify(repository).deleteOlderThan(now.minusDays(180));
    }

    @Test
    @DisplayName("TC-11: EventService.dismiss + VIEW có impression")
    void tc11_dismissAndImpression() {
        LocalDateTime now = LocalDateTime.now(clock);

        // (a) isPublished false -> DATA_NOT_FOUND "Không tìm thấy LUT", không insert
        when(lutService.isPublished(99)).thenReturn(false);
        UserEvent reqUnpub = new UserEvent();
        reqUnpub.setLutId(99);
        assertThatThrownBy(() -> eventService.dismiss(5, reqUnpub))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(ae.getMessage()).isEqualTo("Không tìm thấy LUT");
                });
        verify(repository, never()).insert(any());

        // (b) lutId null -> DATA_NOT_FOUND "Không tìm thấy LUT", không insert
        UserEvent reqNullLut = new UserEvent();
        assertThatThrownBy(() -> eventService.dismiss(5, reqNullLut))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(ae.getMessage()).isEqualTo("Không tìm thấy LUT");
                });
        verify(repository, never()).insert(any());

        // (c) existsDismiss true -> false, không insert, không phát sự kiện
        when(lutService.isPublished(10)).thenReturn(true);
        when(repository.existsDismiss(5, 10)).thenReturn(true);
        UserEvent reqDup = new UserEvent();
        reqDup.setLutId(10);
        assertThat(eventService.dismiss(5, reqDup)).isFalse();
        verify(repository, never()).insert(any());
        verify(publisher, never()).publishEvent(any());

        // (d) hợp lệ, impressionId 1532 -> true, insert DISMISS có userId, lutId, impressionId 1532, anonId null, createdTime now, phát 1 UserSignalChangedEvent(userId, null, …)
        when(repository.existsDismiss(5, 10)).thenReturn(false);
        UserEvent reqValid = new UserEvent();
        reqValid.setLutId(10);
        reqValid.setImpressionId(1532L);
        assertThat(eventService.dismiss(5, reqValid)).isTrue();

        ArgumentCaptor<UserEvent> eventCaptor = ArgumentCaptor.forClass(UserEvent.class);
        verify(repository).insert(eventCaptor.capture());
        UserEvent inserted = eventCaptor.getValue();
        assertThat(inserted.getUserId()).isEqualTo(5);
        assertThat(inserted.getLutId()).isEqualTo(10);
        assertThat(inserted.getImpressionId()).isEqualTo(1532L);
        assertThat(inserted.getAnonId()).isNull();
        assertThat(inserted.getEventType()).isEqualTo("DISMISS");
        assertThat(inserted.getCreatedTime()).isEqualTo(now);

        ArgumentCaptor<UserSignalChangedEvent> eventPubCaptor = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher).publishEvent(eventPubCaptor.capture());
        assertThat(eventPubCaptor.getValue().userId()).isEqualTo(5);
        assertThat(eventPubCaptor.getValue().anonId()).isNull();
        assertThat(eventPubCaptor.getValue().reason()).isEqualTo("không quan tâm");

        // (e) hợp lệ, impressionId 0 -> impressionId null
        reset(repository, publisher);
        when(repository.existsDismiss(5, 11)).thenReturn(false);
        when(lutService.isPublished(11)).thenReturn(true);
        UserEvent reqImp0 = new UserEvent();
        reqImp0.setLutId(11);
        reqImp0.setImpressionId(0L);
        assertThat(eventService.dismiss(5, reqImp0)).isTrue();
        verify(repository).insert(eventCaptor.capture());
        assertThat(eventCaptor.getValue().getImpressionId()).isNull();

        // (f) record VIEW impressionId 1532 khi existsRecent sẽ trả true -> existsRecent không được gọi, insert, true
        reset(repository);
        UserEvent viewWithImp = new UserEvent();
        viewWithImp.setEventType("VIEW");
        viewWithImp.setLutId(10);
        viewWithImp.setImpressionId(1532L);
        when(repository.existsRecent(any(), any(), any(), any(), any(), any())).thenReturn(true);
        boolean recViewRes = eventService.record(5, viewWithImp);
        assertThat(recViewRes).isTrue();
        verify(repository, never()).existsRecent(any(), any(), any(), any(), any(), any());
        verify(repository).insert(any());

        // (g) record PREVIEW impressionId 1532 khi existsRecent true -> false (chỉ VIEW được miễn)
        reset(repository);
        UserEvent prevWithImp = new UserEvent();
        prevWithImp.setEventType("PREVIEW");
        prevWithImp.setLutId(10);
        prevWithImp.setImpressionId(1532L);
        when(repository.existsRecent(any(), any(), any(), any(), any(), any())).thenReturn(true);
        boolean recPrevRes = eventService.record(5, prevWithImp);
        assertThat(recPrevRes).isFalse();
        verify(repository).existsRecent(any(), any(), eq("PREVIEW"), any(), any(), any());
        verify(repository, never()).insert(any());
    }
}
