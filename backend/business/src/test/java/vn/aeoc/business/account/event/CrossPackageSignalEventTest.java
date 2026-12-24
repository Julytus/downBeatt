package vn.aeoc.business.account.event;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import vn.aeoc.authenticate.service.FileStorageService;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.billing.repository.PaymentOrderRepository;
import vn.aeoc.business.billing.repository.PlanRepository;
import vn.aeoc.business.billing.repository.SubscriptionRepository;
import vn.aeoc.business.billing.service.PaymentActivationService;
import vn.aeoc.business.billing.service.SubscriptionService;
import vn.aeoc.business.collection.repository.CollectionRepository;
import vn.aeoc.business.collection.service.CollectionService;
import vn.aeoc.business.download.repository.DownloadLogRepository;
import vn.aeoc.business.download.service.LutDownloadService;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.business.lut.service.LutService;
import vn.aeoc.entity.data.mysql.billing.PaymentOrder;
import vn.aeoc.entity.data.mysql.billing.Subscription;
import vn.aeoc.entity.data.mysql.collection.CollectionItem;
import vn.aeoc.entity.data.mysql.collection.LutCollection;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.time.Duration;
import java.time.LocalDate;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class CrossPackageSignalEventTest {

    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

    @BeforeEach
    void setUp() {
        reset(publisher);
    }

    @Test
    @DisplayName("TC-14: Phát sự kiện từ các package khác")
    void tc14_crossPackageEvents() {
        Integer userId = 42;
        LocalDate today = LocalDate.of(2026, 11, 10);

        // 1. download thành công -> 1 sự kiện có đúng userId
        DownloadLogRepository dlRepo = mock(DownloadLogRepository.class);
        LutRepository lutRepo = mock(LutRepository.class);
        SubscriptionRepository subRepo = mock(SubscriptionRepository.class);
        PlanRepository planRepo = mock(PlanRepository.class);
        FileStorageService storage = mock(FileStorageService.class);
        TransactionTemplate tx = mock(TransactionTemplate.class);
        doAnswer(inv -> {
            Consumer<TransactionStatus> action = inv.getArgument(0);
            action.accept(null);
            return null;
        }).when(tx).executeWithoutResult(any());

        Lut pubLut = new Lut();
        pubLut.setId(1);
        pubLut.setTitle("Test LUT");
        pubLut.setFileKey("cube/test.cube");
        when(lutRepo.getPublishedById(1)).thenReturn(pubLut);
        when(storage.presignPrivateGet(any(), any(), any(), any())).thenReturn("http://download");

        LutDownloadService downloadService = new LutDownloadService(
                dlRepo, queryExecutor, lutRepo, subRepo, planRepo, storage, tx, publisher, Duration.ofMinutes(5)
        );
        downloadService.download(userId, 1, "127.0.0.1", today);

        ArgumentCaptor<UserSignalChangedEvent> cDownload = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher, times(1)).publishEvent(cDownload.capture());
        assertThat(cDownload.getValue().userId()).isEqualTo(userId);

        // Setup CollectionService
        reset(publisher);
        CollectionRepository collRepo = mock(CollectionRepository.class);
        LutService lutService = mock(LutService.class);
        SubscriptionService subService = mock(SubscriptionService.class);
        when(lutService.isPublished(eq(1))).thenReturn(true);
        when(collRepo.countByUser(userId)).thenReturn(0L);

        CollectionService collService = new CollectionService(
                collRepo, queryExecutor, lutService, subService, publisher, 3
        );

        LutCollection owned = new LutCollection();
        owned.setId(10);
        owned.setUserId(userId);
        owned.setName("Bộ sưu tập 1");
        when(collRepo.getOwned(eq(10), eq(userId))).thenReturn(owned);

        // 2. addItem -> 1 sự kiện
        when(collRepo.addItem(10, 1)).thenReturn(1);
        CollectionItem itemAdd = new CollectionItem();
        itemAdd.setCollectionId(10);
        itemAdd.setLutId(1);
        collService.addItem(userId, itemAdd);
        ArgumentCaptor<UserSignalChangedEvent> cAdd = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher, times(1)).publishEvent(cAdd.capture());
        assertThat(cAdd.getValue().userId()).isEqualTo(userId);

        // 3. removeItem -> 1 sự kiện
        reset(publisher);
        when(collRepo.removeItem(10, 1)).thenReturn(1);
        CollectionItem itemRem = new CollectionItem();
        itemRem.setCollectionId(10);
        itemRem.setLutId(1);
        collService.removeItem(userId, itemRem);
        ArgumentCaptor<UserSignalChangedEvent> cRemove = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher, times(1)).publishEvent(cRemove.capture());
        assertThat(cRemove.getValue().userId()).isEqualTo(userId);

        // 4. delete -> 1 sự kiện
        reset(publisher);
        collService.delete(userId, 10);
        ArgumentCaptor<UserSignalChangedEvent> cDelete = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher, times(1)).publishEvent(cDelete.capture());
        assertThat(cDelete.getValue().userId()).isEqualTo(userId);

        // 5. upsert tạo kèm lutId -> 1 sự kiện
        reset(publisher);
        LutCollection createdWithLut = new LutCollection();
        createdWithLut.setId(11);
        createdWithLut.setName("Mới kèm LUT");
        when(collRepo.insertReturning(any())).thenReturn(createdWithLut);
        when(collRepo.getOwned(eq(11), eq(userId))).thenReturn(createdWithLut);

        LutCollection reqWithLut = new LutCollection();
        reqWithLut.setName("Mới kèm LUT");
        reqWithLut.setLutId(1);
        collService.upsert(userId, reqWithLut, today);
        ArgumentCaptor<UserSignalChangedEvent> cCreateWithLut = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher, times(1)).publishEvent(cCreateWithLut.capture());
        assertThat(cCreateWithLut.getValue().userId()).isEqualTo(userId);

        // 6. upsert tạo không lutId -> 0 sự kiện
        reset(publisher);
        LutCollection createdNoLut = new LutCollection();
        createdNoLut.setId(12);
        createdNoLut.setName("Mới không LUT");
        when(collRepo.insertReturning(any())).thenReturn(createdNoLut);
        when(collRepo.getOwned(eq(12), eq(userId))).thenReturn(createdNoLut);

        LutCollection reqNoLut = new LutCollection();
        reqNoLut.setName("Mới không LUT");
        collService.upsert(userId, reqNoLut, today);
        verify(publisher, never()).publishEvent(any());

        // 7. upsert đổi tên -> 0 sự kiện
        reset(publisher);
        LutCollection reqRename = new LutCollection();
        reqRename.setId(10);
        reqRename.setName("Tên mới");
        collService.upsert(userId, reqRename, today);
        verify(publisher, never()).publishEvent(any());

        // Setup PaymentActivationService
        reset(publisher);
        PaymentOrderRepository orderRepo = mock(PaymentOrderRepository.class);
        when(orderRepo.markPaid(any(), any(), any())).thenReturn(1);
        when(subRepo.findActiveForUpdate(userId)).thenReturn(null);

        PaymentActivationService activationService = new PaymentActivationService(
                orderRepo, subRepo, planRepo, publisher
        );

        // 8. activate đơn có sourceLutId -> 1 sự kiện
        PaymentOrder orderWithSource = new PaymentOrder();
        orderWithSource.setId(100);
        orderWithSource.setUserId(userId);
        orderWithSource.setPlanId(2);
        orderWithSource.setCycle("MONTH");
        orderWithSource.setSourceLutId(1);
        activationService.activate(orderWithSource, "REF", "{}", today);
        ArgumentCaptor<UserSignalChangedEvent> cActWithSource = ArgumentCaptor.forClass(UserSignalChangedEvent.class);
        verify(publisher, times(1)).publishEvent(cActWithSource.capture());
        assertThat(cActWithSource.getValue().userId()).isEqualTo(userId);

        // 9. activate đơn không có sourceLutId -> 0 sự kiện
        reset(publisher);
        PaymentOrder orderNoSource = new PaymentOrder();
        orderNoSource.setId(101);
        orderNoSource.setUserId(userId);
        orderNoSource.setPlanId(2);
        orderNoSource.setCycle("MONTH");
        orderNoSource.setSourceLutId(null);
        activationService.activate(orderNoSource, "REF", "{}", today);
        verify(publisher, never()).publishEvent(any());
    }
}
