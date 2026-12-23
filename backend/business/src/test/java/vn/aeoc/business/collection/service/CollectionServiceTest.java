package vn.aeoc.business.collection.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.billing.service.SubscriptionService;
import vn.aeoc.business.collection.repository.CollectionRepository;
import vn.aeoc.business.collection.repository.CollectionRepository.PublishedItem;
import vn.aeoc.business.lut.service.LutService;
import vn.aeoc.entity.data.mysql.billing.Subscription;
import vn.aeoc.entity.data.mysql.collection.CollectionItem;
import vn.aeoc.entity.data.mysql.collection.LutCollection;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CollectionServiceTest {

    private final CollectionRepository repository = mock(CollectionRepository.class);
    private final LutService lutService = mock(LutService.class);
    private final SubscriptionService subscriptionService = mock(SubscriptionService.class);
    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
    private final LocalDate today = LocalDate.of(2026, 11, 10);

    private CollectionService service;

    @BeforeEach
    void setUp() {
        reset(repository, lutService, subscriptionService, publisher);
        service = new CollectionService(repository, queryExecutor, lutService, subscriptionService, publisher, 3);
    }

    @Test
    @DisplayName("TC-01: Giới hạn gói Miễn phí (freeLimit = 3)")
    void tc01_freePlanLimit() {
        when(subscriptionService.findActiveByUserId(eq(1), any(LocalDate.class))).thenReturn(null);

        // count = 3 -> COLLECTION_LIMIT
        when(repository.countByUser(1)).thenReturn(3L);
        LutCollection req = new LutCollection();
        req.setName("Bộ 4");
        assertThatThrownBy(() -> service.upsert(1, req, today))
                .isInstanceOf(AppException.class)
                .satisfies(e -> assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.COLLECTION_LIMIT));
        verify(repository, never()).insertReturning(any());

        // count = 2 -> insert 1 lần
        when(repository.countByUser(1)).thenReturn(2L);
        when(repository.existsName(1, "Bộ 3", null)).thenReturn(false);
        LutCollection created = new LutCollection();
        created.setId(10);
        created.setName("Bộ 3");
        when(repository.insertReturning(any())).thenReturn(created);
        LutCollection req2 = new LutCollection();
        req2.setName("Bộ 3");
        LutCollection r2 = service.upsert(1, req2, today);
        assertThat(r2).isNotNull();
        verify(repository, times(1)).insertReturning(any());

        // có subscription và count = 5 -> insert 1 lần, không ném lỗi
        when(subscriptionService.findActiveByUserId(eq(2), any(LocalDate.class))).thenReturn(new Subscription());
        when(repository.countByUser(2)).thenReturn(5L);
        when(repository.existsName(2, "Bộ 6", null)).thenReturn(false);
        LutCollection created2 = new LutCollection();
        created2.setId(20);
        created2.setName("Bộ 6");
        when(repository.insertReturning(any())).thenReturn(created2);
        LutCollection req3 = new LutCollection();
        req3.setName("Bộ 6");
        LutCollection r3 = service.upsert(2, req3, today);
        assertThat(r3).isNotNull();
        verify(repository, times(2)).insertReturning(any());
    }

    @Test
    @DisplayName("TC-02: Tên trùng khi tạo (existsName = true hoặc DuplicateKeyException)")
    void tc02_duplicateNameOnCreate() {
        when(subscriptionService.findActiveByUserId(anyInt(), any(LocalDate.class))).thenReturn(new Subscription());

        // Lần 1: existsName = true
        when(repository.existsName(1, "Ấm", null)).thenReturn(true);
        LutCollection req1 = new LutCollection();
        req1.setName("Ấm");
        assertThatThrownBy(() -> service.upsert(1, req1, today))
                .isInstanceOf(AppException.class)
                .satisfies(e -> assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.COLLECTION_NAME_EXISTS));
        verify(repository, never()).insertReturning(any());

        // Lần 2: existsName = false nhưng insertReturning ném DuplicateKeyException
        when(repository.existsName(1, "Ấm", null)).thenReturn(false);
        when(repository.insertReturning(any())).thenThrow(new DuplicateKeyException("Duplicate entry"));
        assertThatThrownBy(() -> service.upsert(1, req1, today))
                .isInstanceOf(AppException.class)
                .satisfies(e -> assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.COLLECTION_NAME_EXISTS));
    }

    @Test
    @DisplayName("TC-03: Field server quản ghi đè (id null, userId token, trim name, createdTime null, response userId null)")
    void tc03_serverManagedFieldsOverwritten() {
        when(subscriptionService.findActiveByUserId(anyInt(), any(LocalDate.class))).thenReturn(new Subscription());
        when(repository.existsName(anyInt(), anyString(), any())).thenReturn(false);

        LutCollection created = new LutCollection();
        created.setId(100);
        created.setName("Cưới");
        when(repository.insertReturning(any())).thenReturn(created);

        LutCollection req = new LutCollection();
        req.setId(0);
        req.setUserId(999);
        req.setName("  Cưới  ");
        req.setCreatedTime(LocalDateTime.of(2000, 1, 1, 0, 0));

        LutCollection res = service.upsert(5, req, today);

        ArgumentCaptor<LutCollection> captor = ArgumentCaptor.forClass(LutCollection.class);
        verify(repository).insertReturning(captor.capture());
        LutCollection inserted = captor.getValue();
        assertThat(inserted.getId()).isNull();
        assertThat(inserted.getUserId()).isEqualTo(5);
        assertThat(inserted.getName()).isEqualTo("Cưới");
        assertThat(inserted.getCreatedTime()).isNull();
        assertThat(res.getUserId()).isNull();
    }

    @Test
    @DisplayName("TC-04: Tạo kèm LUT (LUT chưa xuất bản -> 404, xuất bản -> thêm LUT vào bộ)")
    void tc04_createWithLut() {
        when(subscriptionService.findActiveByUserId(anyInt(), any(LocalDate.class))).thenReturn(new Subscription());
        when(repository.existsName(anyInt(), anyString(), any())).thenReturn(false);

        // (a) isPublished(7) = false -> DATA_NOT_FOUND, không gọi countByUser, không insert
        when(lutService.isPublished(7)).thenReturn(false);
        LutCollection reqA = new LutCollection();
        reqA.setName("Thử");
        reqA.setLutId(7);
        assertThatThrownBy(() -> service.upsert(1, reqA, today))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(e.getMessage()).isEqualTo("Không tìm thấy LUT");
                });
        verify(repository, never()).countByUser(anyInt());
        verify(repository, never()).insertReturning(any());

        // (b) isPublished(7) = true -> insert collection rồi addItem(id, 7), response containsLut true
        when(lutService.isPublished(7)).thenReturn(true);
        LutCollection created = new LutCollection();
        created.setId(77);
        created.setName("Thử");
        when(repository.insertReturning(any())).thenReturn(created);
        when(repository.getOwned(77, 1)).thenReturn(created);

        LutCollection res = service.upsert(1, reqA, today);
        verify(repository).addItem(77, 7);
        assertThat(res.getContainsLut()).isTrue();
    }

    @Test
    @DisplayName("TC-05: Đổi tên (không sở hữu -> 404, updateName với excludeId, Miễn phí đủ 3 bộ vẫn đổi được)")
    void tc05_rename() {
        // (a) getOwned = null -> 404, không updateName
        when(repository.getOwned(12, 1)).thenReturn(null);
        LutCollection req = new LutCollection();
        req.setId(12);
        req.setName("Tên mới");
        assertThatThrownBy(() -> service.upsert(1, req, today))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(e.getMessage()).isEqualTo("Không tìm thấy bộ sưu tập");
                });
        verify(repository, never()).updateName(anyInt(), anyString());

        // (b) own, existsName(..., excludeId = 12) = false -> updateName 1 lần với excludeId 12
        LutCollection existing = new LutCollection();
        existing.setId(12);
        existing.setName("Tên cũ");
        when(repository.getOwned(12, 1)).thenReturn(existing);
        when(repository.existsName(1, "Tên mới", 12)).thenReturn(false);

        service.upsert(1, req, today);
        verify(repository).existsName(1, "Tên mới", 12);
        verify(repository).updateName(12, "Tên mới");

        // (c) Khách Miễn phí có 3 bộ đổi tên -> thành công, không ném COLLECTION_LIMIT
        when(subscriptionService.findActiveByUserId(eq(1), any(LocalDate.class))).thenReturn(null);
        when(repository.countByUser(1)).thenReturn(3L);
        when(repository.existsName(1, "Tên khác", 12)).thenReturn(false);
        LutCollection reqC = new LutCollection();
        reqC.setId(12);
        reqC.setName("Tên khác");
        LutCollection resC = service.upsert(1, reqC, today);
        assertThat(resC).isNotNull();
    }

    @Test
    @DisplayName("TC-06: Thêm LUT (không sở hữu bộ -> 404, LUT chưa xuất bản -> 404, addItem trả 0 -> không touch, trả 1 -> touch 1 lần)")
    void tc06_addItem() {
        CollectionItem item = new CollectionItem();
        item.setCollectionId(10);
        item.setLutId(5);

        // (a) bộ không phải của khách -> 404, không kiểm LUT
        when(repository.getOwned(10, 1)).thenReturn(null);
        assertThatThrownBy(() -> service.addItem(1, item))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(e.getMessage()).isEqualTo("Không tìm thấy bộ sưu tập");
                });
        verify(lutService, never()).isPublished(anyInt());

        // (b) LUT chưa xuất bản -> 404, không addItem
        LutCollection own = new LutCollection();
        own.setId(10);
        when(repository.getOwned(10, 1)).thenReturn(own);
        when(lutService.isPublished(5)).thenReturn(false);
        assertThatThrownBy(() -> service.addItem(1, item))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    assertThat(((AppException) e).getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(e.getMessage()).isEqualTo("Không tìm thấy LUT");
                });
        verify(repository, never()).addItem(anyInt(), anyInt());

        // (c) addItem trả 0 (đã có) -> không touch, response containsLut true
        when(lutService.isPublished(5)).thenReturn(true);
        when(repository.addItem(10, 5)).thenReturn(0);
        LutCollection resC = service.addItem(1, item);
        verify(repository, never()).touch(10);
        assertThat(resC.getContainsLut()).isTrue();

        // (d) addItem trả 1 -> touch(id) 1 lần
        when(repository.addItem(10, 5)).thenReturn(1);
        LutCollection resD = service.addItem(1, item);
        verify(repository, times(1)).touch(10);
        assertThat(resD.getContainsLut()).isTrue();
    }

    @Test
    @DisplayName("TC-07: Bỏ LUT, xoá bộ của người khác (getOwned = null -> 404, không gọi removeItem / delete)")
    void tc07_removeItemAndDeleteOtherUser() {
        when(repository.getOwned(99, 1)).thenReturn(null);

        CollectionItem item = new CollectionItem();
        item.setCollectionId(99);
        item.setLutId(5);

        assertThatThrownBy(() -> service.removeItem(1, item))
                .isInstanceOf(AppException.class)
                .satisfies(e -> assertThat(e.getMessage()).isEqualTo("Không tìm thấy bộ sưu tập"));
        verify(repository, never()).removeItem(anyInt(), anyInt());

        assertThatThrownBy(() -> service.delete(1, 99))
                .isInstanceOf(AppException.class)
                .satisfies(e -> assertThat(e.getMessage()).isEqualTo("Không tìm thấy bộ sưu tập"));
        verify(repository, never()).delete(anyInt());
    }

    @Test
    @DisplayName("TC-08: Gom số LUT và ảnh ghép (không N+1, publishedItems gọi đúng 1 lần, thứ tự 4 ảnh đầu)")
    void tc08_myListPublishedItemsAggregation() {
        LutCollection collA = new LutCollection();
        collA.setId(1);
        collA.setName("A");

        LutCollection collB = new LutCollection();
        collB.setId(2);
        collB.setName("B");

        when(repository.listByUser(1)).thenReturn(List.of(collA, collB));

        List<PublishedItem> items = List.of(
                new PublishedItem(1, 101, "http://cover1.jpg"),
                new PublishedItem(1, 102, "http://cover2.jpg"),
                new PublishedItem(1, 103, "http://cover3.jpg"),
                new PublishedItem(1, 104, "http://cover4.jpg"),
                new PublishedItem(1, 105, "http://cover5.jpg")
        );
        when(repository.publishedItems(List.of(1, 2))).thenReturn(items);

        List<LutCollection> result = service.myList(1, null);

        verify(repository, times(1)).publishedItems(List.of(1, 2));
        verify(repository, never()).collectionIdsContaining(any(), any());

        assertThat(result).hasSize(2);
        LutCollection resA = result.get(0);
        assertThat(resA.getItemCount()).isEqualTo(5);
        assertThat(resA.getCoverUrls()).containsExactly(
                "http://cover1.jpg", "http://cover2.jpg", "http://cover3.jpg", "http://cover4.jpg"
        );
        assertThat(resA.getContainsLut()).isNull();
        assertThat(resA.getUserId()).isNull();

        LutCollection resB = result.get(1);
        assertThat(resB.getItemCount()).isEqualTo(0);
        assertThat(resB.getCoverUrls()).isEmpty();
        assertThat(resB.getContainsLut()).isNull();
        assertThat(resB.getUserId()).isNull();
    }
}
