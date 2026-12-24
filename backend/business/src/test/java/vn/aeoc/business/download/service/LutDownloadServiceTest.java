package vn.aeoc.business.download.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;
import vn.aeoc.authenticate.service.FileStorageService;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.billing.repository.PlanRepository;
import vn.aeoc.business.billing.repository.SubscriptionRepository;
import vn.aeoc.business.download.repository.DownloadLogRepository;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.entity.data.mysql.billing.Plan;
import vn.aeoc.entity.data.mysql.billing.Subscription;
import vn.aeoc.entity.data.mysql.download.DownloadLog;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.time.Duration;
import java.time.LocalDate;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class LutDownloadServiceTest {
    private final DownloadLogRepository downloadLogRepository = mock(DownloadLogRepository.class);
    private final LutRepository lutRepository = mock(LutRepository.class);
    private final SubscriptionRepository subscriptionRepository = mock(SubscriptionRepository.class);
    private final PlanRepository planRepository = mock(PlanRepository.class);
    private final FileStorageService fileStorageService = mock(FileStorageService.class);
    private final TransactionTemplate transactionTemplate = mock(TransactionTemplate.class);
    private final ApplicationEventPublisher publisher = mock(ApplicationEventPublisher.class);

    private final LocalDate fixedToday = LocalDate.of(2026, 11, 10);
    private final Duration ttl = Duration.ofMinutes(5);

    private LutDownloadService lutDownloadService;
    private Lut normalLut;
    private Lut premiumLut;
    private Plan proPlan;
    private Plan studioPlan;

    @BeforeEach
    void setUp() {
        reset(downloadLogRepository, lutRepository, subscriptionRepository, planRepository, fileStorageService, transactionTemplate, publisher);

        doAnswer(inv -> {
            Consumer<TransactionStatus> action = inv.getArgument(0);
            action.accept(null);
            return null;
        }).when(transactionTemplate).executeWithoutResult(any());

        lutDownloadService = new LutDownloadService(
                downloadLogRepository,
                new QueryExecutor(Runnable::run),
                lutRepository,
                subscriptionRepository,
                planRepository,
                fileStorageService,
                transactionTemplate,
                publisher,
                ttl
        );

        normalLut = new Lut();
        normalLut.setId(1);
        normalLut.setTitle("Đà Lạt Tải Thử");
        normalLut.setSlug("da-lat-tai-thu");
        normalLut.setIsPremium(0);
        normalLut.setFileKey("lut/da-lat-tai-thu.cube");

        premiumLut = new Lut();
        premiumLut.setId(2);
        premiumLut.setTitle("Băng Đêm Tải Thử");
        premiumLut.setSlug("bang-dem-tai-thu");
        premiumLut.setIsPremium(1);
        premiumLut.setFileKey("lut/bang-dem-tai-thu.cube");

        proPlan = new Plan();
        proPlan.setId(2);
        proPlan.setCode("pro");
        proPlan.setCanDownloadPremium(1);

        studioPlan = new Plan();
        studioPlan.setId(3);
        studioPlan.setCode("studio");
        studioPlan.setCanDownloadPremium(1);

        when(planRepository.getById(2)).thenReturn(proPlan);
        when(planRepository.getById(3)).thenReturn(studioPlan);
    }

    @Test
    @DisplayName("TC-04: 404 DATA_NOT_FOUND 'Không tìm thấy LUT' trước mọi bước khác")
    void tc04_notFoundBeforeOtherSteps() {
        when(lutRepository.getPublishedById(999999)).thenReturn(null);
        when(lutRepository.getPublishedById(null)).thenReturn(null);

        assertThatThrownBy(() -> lutDownloadService.download(100, 999999, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(appEx.getMessage()).isEqualTo("Không tìm thấy LUT");
                });

        assertThatThrownBy(() -> lutDownloadService.download(100, null, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException appEx = (AppException) e;
                    assertThat(appEx.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(appEx.getMessage()).isEqualTo("Không tìm thấy LUT");
                });

        verifyNoInteractions(fileStorageService);
        verify(downloadLogRepository, never()).insert(any());
        verify(lutRepository, never()).increaseDownloadCount(any());
    }

    @Test
    @DisplayName("TC-05: Luật gói với LUT ★")
    void tc05_planRuleWithPremiumLut() {
        when(lutRepository.getPublishedById(2)).thenReturn(premiumLut);
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.presignPrivateGet(anyString(), any(), anyString(), anyString()))
                .thenReturn("http://localhost:9020/downbeat-lut/zip/lut/bang-dem-tai-thu/Bang-Dem-Tai-Thu-LUT-DownBeat.zip?signed");

        // (a) Không có subscription
        when(subscriptionRepository.findActiveByUserId(100, fixedToday)).thenReturn(null);
        assertThatThrownBy(() -> lutDownloadService.download(100, 2, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.PLAN_REQUIRED);
        verifyNoInteractions(fileStorageService);
        verify(downloadLogRepository, never()).insert(any());

        // (b) Gói Pro còn hạn
        Subscription proSub = new Subscription();
        proSub.setPlanId(2);
        proSub.setEndDate(fixedToday);
        when(subscriptionRepository.findActiveByUserId(101, fixedToday)).thenReturn(proSub);

        DownloadLog resPro = lutDownloadService.download(101, 2, "127.0.0.1", fixedToday);
        assertThat(resPro.getFileName()).isEqualTo("Bang-Dem-Tai-Thu-LUT-DownBeat.zip");
        assertThat(resPro.getUrl()).contains("Bang-Dem-Tai-Thu-LUT-DownBeat.zip");

        ArgumentCaptor<DownloadLog> logCaptorPro = ArgumentCaptor.forClass(DownloadLog.class);
        verify(downloadLogRepository).insert(logCaptorPro.capture());
        assertThat(logCaptorPro.getValue().getPlanCode()).isEqualTo("pro");
        verify(lutRepository).increaseDownloadCount(2);

        // (c) Gói Studio còn hạn
        Subscription studioSub = new Subscription();
        studioSub.setPlanId(3);
        studioSub.setEndDate(fixedToday.plusDays(20));
        when(subscriptionRepository.findActiveByUserId(102, fixedToday)).thenReturn(studioSub);

        DownloadLog resStudio = lutDownloadService.download(102, 2, "127.0.0.1", fixedToday);
        assertThat(resStudio.getFileName()).isEqualTo("Bang-Dem-Tai-Thu-LUT-DownBeat.zip");

        ArgumentCaptor<DownloadLog> logCaptorStudio = ArgumentCaptor.forClass(DownloadLog.class);
        verify(downloadLogRepository, times(2)).insert(logCaptorStudio.capture());
        assertThat(logCaptorStudio.getValue().getPlanCode()).isEqualTo("studio");
        verify(lutRepository, times(2)).increaseDownloadCount(2);

        // (d) findActiveByUserId trả null vì đã hết hạn
        when(subscriptionRepository.findActiveByUserId(103, fixedToday)).thenReturn(null);
        assertThatThrownBy(() -> lutDownloadService.download(103, 2, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.PLAN_REQUIRED);
    }

    @Test
    @DisplayName("TC-06: LUT thường ghi đúng gói đang dùng")
    void tc06_normalLutLogsPlanCode() {
        when(lutRepository.getPublishedById(1)).thenReturn(normalLut);
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.presignPrivateGet(anyString(), any(), anyString(), anyString()))
                .thenReturn("http://localhost:9020/downbeat-lut/zip/lut/da-lat-tai-thu/Da-Lat-Tai-Thu-LUT-DownBeat.zip?signed");

        // Khách Pro còn hạn tải LUT thường -> log plan_code = "pro"
        Subscription proSub = new Subscription();
        proSub.setPlanId(2);
        when(subscriptionRepository.findActiveByUserId(201, fixedToday)).thenReturn(proSub);

        DownloadLog resPro = lutDownloadService.download(201, 1, "127.0.0.1", fixedToday);
        assertThat(resPro.getFileName()).isEqualTo("Da-Lat-Tai-Thu-LUT-DownBeat.zip");

        ArgumentCaptor<DownloadLog> captor = ArgumentCaptor.forClass(DownloadLog.class);
        verify(downloadLogRepository).insert(captor.capture());
        assertThat(captor.getValue().getPlanCode()).isEqualTo("pro");

        // Khách không có gói tải LUT thường -> log plan_code = "free"
        when(subscriptionRepository.findActiveByUserId(202, fixedToday)).thenReturn(null);
        DownloadLog resFree = lutDownloadService.download(202, 1, "127.0.0.1", fixedToday);
        assertThat(resFree.getFileName()).isEqualTo("Da-Lat-Tai-Thu-LUT-DownBeat.zip");

        verify(downloadLogRepository, times(2)).insert(captor.capture());
        assertThat(captor.getValue().getPlanCode()).isEqualTo("free");
    }

    @Test
    @DisplayName("TC-07: Zip đã có thì không đóng gói lại")
    void tc07_existingZipNotRepackaged() {
        when(lutRepository.getPublishedById(1)).thenReturn(normalLut);
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.presignPrivateGet(anyString(), any(), anyString(), anyString()))
                .thenReturn("http://localhost:9020/downbeat-lut/zip/presigned");

        DownloadLog result = lutDownloadService.download(300, 1, "127.0.0.1", fixedToday);

        assertThat(result.getUrl()).isEqualTo("http://localhost:9020/downbeat-lut/zip/presigned");
        verify(fileStorageService, never()).readPrivate(anyString());
        verify(fileStorageService, never()).putPrivate(anyString(), any(), anyString());
        verify(fileStorageService).presignPrivateGet(
                eq("zip/lut/da-lat-tai-thu/Da-Lat-Tai-Thu-LUT-DownBeat.zip"),
                eq(ttl),
                eq("Da-Lat-Tai-Thu-LUT-DownBeat.zip"),
                eq("application/zip")
        );
    }

    @Test
    @DisplayName("TC-08: Zip chưa có thì đóng gói")
    void tc08_newZipIsPackaged() {
        when(lutRepository.getPublishedById(1)).thenReturn(normalLut);
        when(fileStorageService.existsPrivate(anyString())).thenReturn(false);
        when(fileStorageService.readPrivate("lut/da-lat-tai-thu.cube")).thenReturn(new byte[]{1, 2, 3});
        when(fileStorageService.presignPrivateGet(anyString(), any(), anyString(), anyString()))
                .thenReturn("http://localhost:9020/downbeat-lut/zip/presigned");

        DownloadLog result = lutDownloadService.download(300, 1, "127.0.0.1", fixedToday);

        assertThat(result.getUrl()).isEqualTo("http://localhost:9020/downbeat-lut/zip/presigned");
        verify(fileStorageService, times(1)).readPrivate("lut/da-lat-tai-thu.cube");
        verify(fileStorageService, times(1)).putPrivate(
                eq("zip/lut/da-lat-tai-thu/Da-Lat-Tai-Thu-LUT-DownBeat.zip"),
                any(byte[].class),
                eq("application/zip")
        );
        verify(fileStorageService, times(1)).presignPrivateGet(
                eq("zip/lut/da-lat-tai-thu/Da-Lat-Tai-Thu-LUT-DownBeat.zip"),
                eq(ttl),
                eq("Da-Lat-Tai-Thu-LUT-DownBeat.zip"),
                eq("application/zip")
        );
    }

    @Test
    @DisplayName("TC-09: MinIO lỗi thì không ghi DB")
    void tc09_minioErrorDoesNotWriteToDb() {
        // (a) file_key null
        Lut noFileKeyLut = new Lut();
        noFileKeyLut.setId(10);
        noFileKeyLut.setTitle("Không Có File");
        noFileKeyLut.setFileKey(null);
        when(lutRepository.getPublishedById(10)).thenReturn(noFileKeyLut);

        assertThatThrownBy(() -> lutDownloadService.download(400, 10, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LUT_FILE_UNAVAILABLE);

        // (b) readPrivate ném exception
        when(lutRepository.getPublishedById(1)).thenReturn(normalLut);
        when(fileStorageService.existsPrivate(anyString())).thenReturn(false);
        when(fileStorageService.readPrivate("lut/da-lat-tai-thu.cube"))
                .thenThrow(new AppException(ErrorCode.UPLOAD_FILE_FAILED, "Không đọc được file"));

        assertThatThrownBy(() -> lutDownloadService.download(400, 1, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LUT_FILE_UNAVAILABLE);

        // (c) presignPrivateGet ném exception
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.presignPrivateGet(anyString(), any(), anyString(), anyString()))
                .thenThrow(new AppException(ErrorCode.LUT_FILE_UNAVAILABLE));

        assertThatThrownBy(() -> lutDownloadService.download(400, 1, "127.0.0.1", fixedToday))
                .isInstanceOf(AppException.class)
                .hasFieldOrPropertyWithValue("errorCode", ErrorCode.LUT_FILE_UNAVAILABLE);

        // Cả 3 trường hợp không insert log và không tăng download count
        verify(downloadLogRepository, never()).insert(any());
        verify(lutRepository, never()).increaseDownloadCount(any());
    }
}
