package vn.aeoc.business.lut.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.multipart.MultipartFile;
import vn.aeoc.authenticate.service.FileStorageService;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.lut.event.LutCatalogChangedEvent;
import vn.aeoc.business.lut.repository.LutColorFeatureRepository;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.entity.data.mysql.auth.User;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.lut.LutCategory;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class LutAdminServiceTest {

    private final LutRepository repository = mock(LutRepository.class);
    private final LutColorFeatureService lutColorFeatureService = mock(LutColorFeatureService.class);
    private final LutColorFeatureRepository lutColorFeatureRepository = mock(LutColorFeatureRepository.class);
    private final FileStorageService fileStorageService = mock(FileStorageService.class);
    private final org.springframework.context.ApplicationEventPublisher eventPublisher = mock(org.springframework.context.ApplicationEventPublisher.class);
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

    private final LutAdminService service = new LutAdminService(
            repository,
            lutColorFeatureService,
            lutColorFeatureRepository,
            fileStorageService,
            queryExecutor,
            eventPublisher
    );

    @Test
    void TC02_createOverwritesServerFieldsAndNormalizesTags() {
        when(repository.existsCreator(3)).thenReturn(true);
        LutCategory cat = new LutCategory();
        cat.setId(10);
        cat.setSlug("phim-nhua");
        when(repository.getCategoriesBySlugs(List.of("phim-nhua"))).thenReturn(List.of(cat));
        when(repository.existsBySlug("kodak-moi")).thenReturn(false);

        User login = new User();
        login.setId(1);

        Lut req = new Lut();
        req.setTitle(" Kodak Mới ");
        req.setCreatorId(3);
        req.setStyle("phim-nhua");
        req.setStatus("PUBLISHED");
        req.setSlug("x");
        req.setDownloadCount(9);
        req.setTags(List.of(" Grain ", "grain", "Hoàng   Hôn", ""));
        req.setCategories(List.of("phim-nhua", "phim-nhua"));

        when(repository.insertReturning(any(Lut.class))).thenAnswer(inv -> {
            Lut arg = inv.getArgument(0);
            arg.setId(41);
            return arg;
        });

        Lut detail = new Lut();
        detail.setId(41);
        detail.setTitle("Kodak Mới");
        when(repository.getById(41)).thenReturn(detail);
        when(repository.getAdminById(41)).thenReturn(detail);

        service.upsert(login, req);

        var captor = ArgumentCaptor.forClass(Lut.class);
        verify(repository).insertReturning(captor.capture());
        Lut inserted = captor.getValue();
        assertThat(inserted.getTitle()).isEqualTo("Kodak Mới");
        assertThat(inserted.getStatus()).isEqualTo("DRAFT");
        assertThat(inserted.getSlug()).isEqualTo("kodak-moi");
        assertThat(inserted.getDownloadCount()).isEqualTo(0);
        assertThat(inserted.getCreatedBy()).isEqualTo(1);

        verify(repository).replaceTags(eq(41), eq(List.of("grain", "hoàng hôn")));
        verify(repository).replaceCategories(eq(41), eq(List.of(10)));
    }

    @Test
    void TC03_updateOnlyUpdatesAllowedColumnsAndValidatesReferences() {
        Lut lut41 = new Lut();
        lut41.setId(41);
        lut41.setStatus("DRAFT");
        lut41.setSlug("kodak-moi");
        lut41.setTitle("Cũ");
        when(repository.getById(41)).thenReturn(lut41);
        when(repository.getAdminById(41)).thenReturn(lut41);
        when(repository.existsCreator(3)).thenReturn(true);

        // (a) upsert id 41, title "Tên Khác", slug "y", status "PUBLISHED"
        Lut reqA = new Lut();
        reqA.setId(41);
        reqA.setTitle("Tên Khác");
        reqA.setCreatorId(3);
        reqA.setSlug("y");
        reqA.setStatus("PUBLISHED");
        service.upsert(new User(), reqA);

        var captor = ArgumentCaptor.forClass(Lut.class);
        verify(repository).updateInfo(captor.capture());
        Lut updated = captor.getValue();
        assertThat(updated.getTitle()).isEqualTo("Tên Khác");
        assertThat(updated.getSlug()).isEqualTo("kodak-moi");
        assertThat(updated.getStatus()).isEqualTo("DRAFT");

        // (b) creatorId 999
        when(repository.existsCreator(999)).thenReturn(false);
        Lut reqB = new Lut();
        reqB.setId(41);
        reqB.setCreatorId(999);
        AppException errB = catchThrowableOfType(() -> service.upsert(new User(), reqB), AppException.class);
        assertThat(errB.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
        assertThat(errB.getMessage()).isEqualTo("Tác giả không tồn tại");

        // (c) categories ["khong-co"]
        Lut reqC = new Lut();
        reqC.setId(41);
        reqC.setCreatorId(3);
        reqC.setCategories(List.of("khong-co"));
        when(repository.getCategoriesBySlugs(List.of("khong-co"))).thenReturn(List.of());
        AppException errC = catchThrowableOfType(() -> service.upsert(new User(), reqC), AppException.class);
        assertThat(errC.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
        assertThat(errC.getMessage()).isEqualTo("Danh mục không tồn tại: khong-co");

        // (d) id 999
        when(repository.getById(999)).thenReturn(null);
        when(repository.getAdminById(999)).thenReturn(null);
        Lut reqD = new Lut();
        reqD.setId(999);
        reqD.setCreatorId(3);
        AppException errD = catchThrowableOfType(() -> service.upsert(new User(), reqD), AppException.class);
        assertThat(errD.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
        assertThat(errD.getMessage()).isEqualTo("Không tìm thấy LUT");
    }

    @Test
    void TC04_publishConditionOrder() {
        Lut draft = new Lut();
        draft.setId(41);
        draft.setStatus("DRAFT");
        draft.setPreviewType("BEFORE_AFTER");
        draft.setCoverUrl(null);
        when(repository.getById(41)).thenReturn(draft);
        when(repository.getAdminById(41)).thenReturn(draft);

        // (a) thiếu ảnh bìa -> PREVIEW_MISSING
        assertThatThrownBy(() -> service.publish(41))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.PREVIEW_MISSING);

        // (b) đủ ảnh, VIDEO mà thiếu video -> PREVIEW_MISSING
        draft.setCoverUrl("http://cover.jpg");
        draft.setBeforeUrl("http://before.jpg");
        draft.setAfterUrl("http://after.jpg");
        draft.setPreviewType("VIDEO");
        draft.setPreviewVideoUrl(null);
        assertThatThrownBy(() -> service.publish(41))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.PREVIEW_MISSING);

        // (c) đủ xem trước, chưa có đặc trưng -> LUT_FILE_MISSING
        draft.setPreviewType("BEFORE_AFTER");
        draft.setFileKey(null);
        assertThatThrownBy(() -> service.publish(41))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.LUT_FILE_MISSING);

        draft.setFileKey("lut/41/uuid.cube");
        when(lutColorFeatureRepository.getByLutIds(List.of(41))).thenReturn(List.of());
        assertThatThrownBy(() -> service.publish(41))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.LUT_FILE_MISSING);

        // (d) đủ file, 2 thẻ -> LUT_FEATURE_MISSING
        when(lutColorFeatureRepository.getByLutIds(List.of(41))).thenReturn(List.of(new LutColorFeature()));
        when(repository.getTags(41)).thenReturn(List.of("tag1", "tag2"));
        when(repository.getCategorySlugs(41)).thenReturn(List.of("cat1"));
        LutCategory cat1 = new LutCategory();
        cat1.setGroupCode("phong-cach");
        when(repository.getCategoriesBySlugs(List.of("cat1"))).thenReturn(List.of(cat1));
        assertThatThrownBy(() -> service.publish(41))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.LUT_FEATURE_MISSING);

        // (e) 3 thẻ, chỉ danh mục premiere-pro (phan-mem) -> LUT_FEATURE_MISSING
        when(repository.getTags(41)).thenReturn(List.of("tag1", "tag2", "tag3"));
        when(repository.getCategorySlugs(41)).thenReturn(List.of("premiere-pro"));
        LutCategory catSoftware = new LutCategory();
        catSoftware.setGroupCode("phan-mem");
        when(repository.getCategoriesBySlugs(List.of("premiere-pro"))).thenReturn(List.of(catSoftware));
        assertThatThrownBy(() -> service.publish(41))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.LUT_FEATURE_MISSING);

        // (f) đủ hết -> updateStatus(41, "PUBLISHED", now)
        when(repository.getCategorySlugs(41)).thenReturn(List.of("premiere-pro", "phim-nhua"));
        LutCategory catPhim = new LutCategory();
        catPhim.setGroupCode("phong-cach");
        when(repository.getCategoriesBySlugs(List.of("premiere-pro", "phim-nhua"))).thenReturn(List.of(catSoftware, catPhim));
        service.publish(41);
        verify(repository).updateStatus(eq(41), eq("PUBLISHED"), any(LocalDateTime.class));

        // (g) LUT đang PUBLISHED thiếu ảnh bìa -> trả nguyên, không gọi updateStatus tiếp
        Lut published = new Lut();
        published.setId(42);
        published.setStatus("PUBLISHED");
        published.setCoverUrl(null);
        when(repository.getById(42)).thenReturn(published);
        when(repository.getAdminById(42)).thenReturn(published);
        Lut resG = service.publish(42);
        assertThat(resG.getStatus()).isEqualTo("PUBLISHED");
        verify(repository, never()).updateStatus(eq(42), any(), any());
    }

    @Test
    void TC05_publishedTimePreservedOnRePublishAndHideRules() {
        LocalDateTime t0 = LocalDateTime.of(2026, 1, 1, 10, 0);
        Lut hidden = new Lut();
        hidden.setId(41);
        hidden.setStatus("HIDDEN");
        hidden.setPublishedTime(t0);
        hidden.setCoverUrl("http://cover.jpg");
        hidden.setBeforeUrl("http://before.jpg");
        hidden.setAfterUrl("http://after.jpg");
        hidden.setPreviewType("BEFORE_AFTER");
        hidden.setFileKey("lut/41/uuid.cube");
        when(repository.getById(41)).thenReturn(hidden);
        when(repository.getAdminById(41)).thenReturn(hidden);
        when(lutColorFeatureRepository.getByLutIds(List.of(41))).thenReturn(List.of(new LutColorFeature()));
        when(repository.getTags(41)).thenReturn(List.of("t1", "t2", "t3"));
        when(repository.getCategorySlugs(41)).thenReturn(List.of("cat1"));
        LutCategory cat1 = new LutCategory();
        cat1.setGroupCode("phong-cach");
        when(repository.getCategoriesBySlugs(List.of("cat1"))).thenReturn(List.of(cat1));

        service.publish(41);
        verify(repository).updateStatus(41, "PUBLISHED", t0);

        // hide LUT DRAFT -> BAD_REQUEST "Chỉ ẩn được LUT đang xuất bản"
        Lut draft = new Lut();
        draft.setId(42);
        draft.setStatus("DRAFT");
        when(repository.getById(42)).thenReturn(draft);
        when(repository.getAdminById(42)).thenReturn(draft);
        assertThatThrownBy(() -> service.hide(42))
                .isInstanceOf(AppException.class)
                .hasMessage("Chỉ ẩn được LUT đang xuất bản")
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.BAD_REQUEST);

        // hide LUT HIDDEN -> trả nguyên, không update DB
        Lut resHide = service.hide(41);
        assertThat(resHide.getStatus()).isEqualTo("HIDDEN");
        verify(repository, never()).updateStatus(eq(41), eq("HIDDEN"), any());
    }

    @Test
    void TC06_updatePublishedLutRequiresPublishableConditions() {
        Lut published = new Lut();
        published.setId(41);
        published.setStatus("PUBLISHED");
        published.setTitle("Tên");
        published.setCreatorId(3);
        published.setStyle("lanh");
        published.setCoverUrl("http://cover.jpg");
        published.setBeforeUrl("http://before.jpg");
        published.setAfterUrl("http://after.jpg");
        published.setPreviewType("BEFORE_AFTER");
        published.setFileKey("lut/41/uuid.cube");
        when(repository.getById(41)).thenReturn(published);
        when(repository.getAdminById(41)).thenReturn(published);
        when(repository.existsCreator(3)).thenReturn(true);
        when(lutColorFeatureRepository.getByLutIds(List.of(41))).thenReturn(List.of(new LutColorFeature()));

        LutCategory c1 = new LutCategory();
        c1.setId(1);
        c1.setSlug("cat1");
        c1.setGroupCode("phong-cach");
        when(repository.getCategoriesBySlugs(List.of("cat1"))).thenReturn(List.of(c1));

        // upsert với 2 thẻ -> LUT_FEATURE_MISSING
        Lut req2Tags = new Lut();
        req2Tags.setId(41);
        req2Tags.setCreatorId(3);
        req2Tags.setTags(List.of("tag1", "tag2"));
        req2Tags.setCategories(List.of("cat1"));
        assertThatThrownBy(() -> service.upsert(new User(), req2Tags))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.LUT_FEATURE_MISSING);

        // upsert đổi previewType sang VIDEO khi chưa có video -> PREVIEW_MISSING
        Lut reqVideo = new Lut();
        reqVideo.setId(41);
        reqVideo.setCreatorId(3);
        reqVideo.setPreviewType("VIDEO");
        reqVideo.setTags(List.of("tag1", "tag2", "tag3"));
        reqVideo.setCategories(List.of("cat1"));
        assertThatThrownBy(() -> service.upsert(new User(), reqVideo))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.PREVIEW_MISSING);

        verify(repository, never()).updateInfo(any());
        verify(repository, never()).replaceTags(eq(41), any());
    }

    @Test
    void TC07_deleteRules() {
        // LUT DRAFT lượt tải 0 -> gọi delete(41)
        Lut draft = new Lut();
        draft.setId(41);
        draft.setStatus("DRAFT");
        draft.setDownloadCount(0);
        when(repository.getById(41)).thenReturn(draft);
        when(repository.getAdminById(41)).thenReturn(draft);
        assertThat(service.delete(41)).isEqualTo(41);
        verify(repository).delete(41);

        // LUT PUBLISHED -> 400 "LUT đang xuất bản, hãy ẩn trước khi xoá"
        Lut published = new Lut();
        published.setId(42);
        published.setStatus("PUBLISHED");
        published.setDownloadCount(0);
        when(repository.getById(42)).thenReturn(published);
        when(repository.getAdminById(42)).thenReturn(published);
        assertThatThrownBy(() -> service.delete(42))
                .isInstanceOf(AppException.class)
                .hasMessage("LUT đang xuất bản, hãy ẩn trước khi xoá")
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.BAD_REQUEST);

        // LUT HIDDEN lượt tải 5 -> 400 "LUT đã có lượt tải, chỉ ẩn được, không xoá được"
        Lut hidden = new Lut();
        hidden.setId(43);
        hidden.setStatus("HIDDEN");
        hidden.setDownloadCount(5);
        when(repository.getById(43)).thenReturn(hidden);
        when(repository.getAdminById(43)).thenReturn(hidden);
        assertThatThrownBy(() -> service.delete(43))
                .isInstanceOf(AppException.class)
                .hasMessage("LUT đã có lượt tải, chỉ ẩn được, không xoá được")
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.BAD_REQUEST);

        // id 999 -> 404 DATA_NOT_FOUND
        when(repository.getById(999)).thenReturn(null);
        assertThatThrownBy(() -> service.delete(999))
                .isInstanceOf(AppException.class)
                .hasMessage("Không tìm thấy LUT")
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.DATA_NOT_FOUND);
    }

    @Test
    void TC08_uploadValidationAndSuccess() {
        Lut lut41 = new Lut();
        lut41.setId(41);
        when(repository.getById(41)).thenReturn(lut41);
        when(repository.getAdminById(41)).thenReturn(lut41);

        // (a) CUBE file "x.txt" -> 415 "Chỉ nhận file .cube"
        doThrow(new AppException(ErrorCode.FILE_TYPE_NOT_ALLOWED, "Chỉ nhận file .cube"))
                .when(fileStorageService).requireExtension(any(), eq(Set.of("cube")), eq("Chỉ nhận file .cube"));
        MockMultipartFile fileTxt = new MockMultipartFile("file", "x.txt", "text/plain", "abc".getBytes());
        assertThatThrownBy(() -> service.upload(41, "CUBE", fileTxt))
                .isInstanceOf(AppException.class)
                .hasMessage("Chỉ nhận file .cube")
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.FILE_TYPE_NOT_ALLOWED);

        // (b) CUBE .cube thiếu dòng -> LUT_FILE_INVALID
        doReturn("cube").when(fileStorageService).requireExtension(any(), eq(Set.of("cube")), any());
        MockMultipartFile fileBadCube = new MockMultipartFile("file", "bad.cube", "application/octet-stream", "TITLE \"bad\"\n".getBytes());
        assertThatThrownBy(() -> service.upload(41, "CUBE", fileBadCube))
                .isInstanceOf(AppException.class)
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.LUT_FILE_INVALID);

        // (c) COVER "a.png" nội dung "<html>" -> 415 "Nội dung file không khớp định dạng .png"
        doReturn("png").when(fileStorageService).requireExtension(any(), eq(Set.of("jpg", "jpeg", "png", "webp")), any());
        doThrow(new AppException(ErrorCode.FILE_TYPE_NOT_ALLOWED, "Nội dung file không khớp định dạng .png"))
                .when(fileStorageService).verifySignature(any(MultipartFile.class), eq("png"));
        MockMultipartFile fileHtml = new MockMultipartFile("file", "a.png", "image/png", "<html></html>".getBytes());
        assertThatThrownBy(() -> service.upload(41, "COVER", fileHtml))
                .isInstanceOf(AppException.class)
                .hasMessage("Nội dung file không khớp định dạng .png");

        // (d) COVER "a.svg" -> "Chỉ nhận ảnh .jpg, .jpeg, .png, .webp"
        doThrow(new AppException(ErrorCode.FILE_TYPE_NOT_ALLOWED, "Chỉ nhận ảnh .jpg, .jpeg, .png, .webp"))
                .when(fileStorageService).requireExtension(any(), eq(Set.of("jpg", "jpeg", "png", "webp")), eq("Chỉ nhận ảnh .jpg, .jpeg, .png, .webp"));
        MockMultipartFile fileSvg = new MockMultipartFile("file", "a.svg", "image/svg+xml", "<svg/>".getBytes());
        assertThatThrownBy(() -> service.upload(41, "COVER", fileSvg))
                .isInstanceOf(AppException.class)
                .hasMessage("Chỉ nhận ảnh .jpg, .jpeg, .png, .webp");

        // (e) COVER png 11 MB -> 413 "File vượt quá dung lượng cho phép (10MB)"
        doReturn("png").when(fileStorageService).requireExtension(any(), eq(Set.of("jpg", "jpeg", "png", "webp")), any());
        doThrow(new AppException(ErrorCode.FILE_TOO_LARGE, "File vượt quá dung lượng cho phép (10MB)"))
                .when(fileStorageService).requireMaxSize(any(), any());
        MockMultipartFile file11Mb = new MockMultipartFile("file", "a.png", "image/png", new byte[11 * 1024 * 1024]);
        assertThatThrownBy(() -> service.upload(41, "COVER", file11Mb))
                .isInstanceOf(AppException.class)
                .hasMessage("File vượt quá dung lượng cho phép (10MB)");

        // (a)-(e) verify không gọi put*
        verify(fileStorageService, never()).putPublic(any(), any(), anyLong(), any());
        verify(fileStorageService, never()).putPrivate(any(), any(), any());

        // (f) VIDEO "v.mp4" đúng magic -> putPublic content-type "video/mp4", ghi preview_video_url
        reset(fileStorageService);
        doReturn("mp4").when(fileStorageService).requireExtension(any(), eq(Set.of("mp4", "webm")), any());
        when(fileStorageService.putPublic(anyString(), any(), anyLong(), eq("video/mp4")))
                .thenReturn("http://downbeat-public/lut/41/video-uuid.mp4");
        byte[] mp4Bytes = new byte[]{0, 0, 0, 0x18, 'f', 't', 'y', 'p', 'm', 'p', '4', '2'};
        MockMultipartFile fileMp4 = new MockMultipartFile("file", "v.mp4", "video/mp4", mp4Bytes);
        service.upload(41, "VIDEO", fileMp4);
        verify(repository).updateVideoUrl(eq(41), eq("http://downbeat-public/lut/41/video-uuid.mp4"));

        // (g) CUBE identity 17 hợp lệ -> putPrivate khoá lut/41/<uuid>.cube, updateFile lut_size 17, computeAndSave
        reset(fileStorageService);
        doReturn("cube").when(fileStorageService).requireExtension(any(), eq(Set.of("cube")), any());
        StringBuilder sb = new StringBuilder("TITLE \"id17\"\nLUT_3D_SIZE 17\n");
        for (int b = 0; b < 17; b++)
            for (int g = 0; g < 17; g++)
                for (int r = 0; r < 17; r++)
                    sb.append(String.format(Locale.ROOT, "%.6f %.6f %.6f\n", r / 16.0, g / 16.0, b / 16.0));
        byte[] cubeBytes = sb.toString().getBytes();
        MockMultipartFile fileCube17 = new MockMultipartFile("file", "id17.cube", "application/octet-stream", cubeBytes);
        service.upload(41, "CUBE", fileCube17);
        var keyCaptor = ArgumentCaptor.forClass(String.class);
        verify(fileStorageService).putPrivate(keyCaptor.capture(), eq(cubeBytes), eq("text/plain; charset=utf-8"));
        assertThat(keyCaptor.getValue()).matches("^lut/41/[a-f0-9-]+\\.cube$");
        verify(repository).updateFile(eq(41), eq(keyCaptor.getValue()), anyInt(), eq(17));
        verify(lutColorFeatureService).computeAndSave(eq(41), eq(cubeBytes));

        // (h) kind "LOGO" -> "Loại file không hợp lệ"
        MockMultipartFile fileLogo = new MockMultipartFile("file", "logo.png", "image/png", new byte[]{1});
        assertThatThrownBy(() -> service.upload(41, "LOGO", fileLogo))
                .isInstanceOf(AppException.class)
                .hasMessage("Loại file không hợp lệ")
                .matches(e -> ((AppException) e).getErrorCode() == ErrorCode.BAD_REQUEST);
    }

    @Test
    void TC14_catalogChangedEvents() {
        // 1. publish LUT nháp đủ điều kiện -> 1 sự kiện (id=1, "xuất bản")
        Lut lut1 = createPublishableLut(1, "DRAFT");
        when(repository.getById(1)).thenReturn(lut1);
        when(repository.getAdminById(1)).thenReturn(lut1);
        when(repository.getTags(1)).thenReturn(List.of("t1", "t2", "t3"));
        when(repository.getCategorySlugs(1)).thenReturn(List.of("cat1"));
        LutCategory cat1 = new LutCategory();
        cat1.setId(10);
        cat1.setSlug("cat1");
        cat1.setGroupCode("phong-cach");
        when(repository.getCategoriesBySlugs(List.of("cat1"))).thenReturn(List.of(cat1));
        when(lutColorFeatureRepository.getByLutIds(List.of(1))).thenReturn(List.of(new LutColorFeature()));

        service.publish(1);
        verify(eventPublisher).publishEvent(new LutCatalogChangedEvent(1, "xuất bản"));

        // 2. publish LUT đã PUBLISHED -> 0 sự kiện
        Lut lut2 = new Lut();
        lut2.setId(2);
        lut2.setStatus("PUBLISHED");
        when(repository.getById(2)).thenReturn(lut2);
        when(repository.getAdminById(2)).thenReturn(lut2);

        service.publish(2);
        verifyNoMoreInteractions(eventPublisher);

        // 3. hide LUT PUBLISHED -> 1 sự kiện (id=3, "ẩn")
        Lut lut3 = new Lut();
        lut3.setId(3);
        lut3.setStatus("PUBLISHED");
        when(repository.getById(3)).thenReturn(lut3);
        when(repository.getAdminById(3)).thenReturn(lut3);

        service.hide(3);
        verify(eventPublisher).publishEvent(new LutCatalogChangedEvent(3, "ẩn"));

        // 4. hide LUT HIDDEN -> 0 sự kiện
        Lut lut4 = new Lut();
        lut4.setId(4);
        lut4.setStatus("HIDDEN");
        when(repository.getById(4)).thenReturn(lut4);
        when(repository.getAdminById(4)).thenReturn(lut4);

        service.hide(4);
        verifyNoMoreInteractions(eventPublisher);

        // 5. update LUT PUBLISHED -> 1 sự kiện (id=5, "sửa")
        Lut lut5 = createPublishableLut(5, "PUBLISHED");
        when(repository.getById(5)).thenReturn(lut5);
        when(repository.getAdminById(5)).thenReturn(lut5);
        when(repository.existsCreator(3)).thenReturn(true);
        when(repository.getCategoriesBySlugs(List.of("cat1"))).thenReturn(List.of(cat1));
        when(lutColorFeatureRepository.getByLutIds(List.of(5))).thenReturn(List.of(new LutColorFeature()));

        Lut updateReq5 = createPublishableLut(5, "PUBLISHED");
        User user = new User();
        user.setId(1);
        service.upsert(user, updateReq5);
        verify(eventPublisher).publishEvent(new LutCatalogChangedEvent(5, "sửa"));

        // 6. update LUT DRAFT -> 0 sự kiện
        Lut lut6 = new Lut();
        lut6.setId(6);
        lut6.setStatus("DRAFT");
        when(repository.getById(6)).thenReturn(lut6);
        when(repository.getAdminById(6)).thenReturn(lut6);
        Lut updateReq6 = new Lut();
        updateReq6.setId(6);
        updateReq6.setCreatorId(3);
        service.upsert(user, updateReq6);
        verifyNoMoreInteractions(eventPublisher);

        // 7. upload CUBE cho LUT PUBLISHED -> 1 sự kiện (id=7, "đổi file .cube")
        Lut lut7 = new Lut();
        lut7.setId(7);
        lut7.setStatus("PUBLISHED");
        lut7.setFileKey("lut/7.cube");
        when(repository.getById(7)).thenReturn(lut7);
        when(repository.getAdminById(7)).thenReturn(lut7);
        doReturn("cube").when(fileStorageService).requireExtension(any(), eq(Set.of("cube")), any());
        StringBuilder sb = new StringBuilder("TITLE \"id17\"\nLUT_3D_SIZE 17\n");
        for (int b = 0; b < 17; b++)
            for (int g = 0; g < 17; g++)
                for (int r = 0; r < 17; r++)
                    sb.append(String.format(Locale.ROOT, "%.6f %.6f %.6f\n", r / 16.0, g / 16.0, b / 16.0));
        byte[] cubeBytes = sb.toString().getBytes();
        MockMultipartFile cubeFile = new MockMultipartFile("file", "test.cube", "application/octet-stream", cubeBytes);
        service.upload(7, "CUBE", cubeFile);
        verify(eventPublisher).publishEvent(new LutCatalogChangedEvent(7, "đổi file .cube"));

        // 8. upload CUBE cho LUT DRAFT -> 0 sự kiện
        Lut lut8 = new Lut();
        lut8.setId(8);
        lut8.setStatus("DRAFT");
        lut8.setFileKey("lut/8.cube");
        when(repository.getById(8)).thenReturn(lut8);
        when(repository.getAdminById(8)).thenReturn(lut8);
        service.upload(8, "CUBE", cubeFile);
        verifyNoMoreInteractions(eventPublisher);

        // 9. upload COVER cho LUT PUBLISHED -> 0 sự kiện
        Lut lut9 = new Lut();
        lut9.setId(9);
        lut9.setStatus("PUBLISHED");
        when(repository.getById(9)).thenReturn(lut9);
        when(repository.getAdminById(9)).thenReturn(lut9);
        doReturn("png").when(fileStorageService).requireExtension(any(), eq(Set.of("jpg", "jpeg", "png", "webp")), any());
        MockMultipartFile coverFile = new MockMultipartFile("file", "cover.png", "image/png", new byte[]{1, 2, 3});
        service.upload(9, "COVER", coverFile);
        verifyNoMoreInteractions(eventPublisher);

        // 10. recompute 2 LUT thành công -> 1 sự kiện (lutId=null, "tính lại đặc trưng màu")
        LutRepository featureLutRepo = mock(LutRepository.class);
        LutColorFeatureRepository featureColorRepo = mock(LutColorFeatureRepository.class);
        FileStorageService featureStorage = mock(FileStorageService.class);
        LutColorFeatureService featureService = new LutColorFeatureService(
                featureColorRepo, featureLutRepo, featureStorage, queryExecutor, eventPublisher
        );

        Lut f1 = new Lut(); f1.setId(11); f1.setFileKey("lut/11.cube");
        Lut f2 = new Lut(); f2.setId(12); f2.setFileKey("lut/12.cube");
        when(featureLutRepo.getAdminByIds(List.of(11, 12))).thenReturn(new ArrayList<>(List.of(f1, f2)));
        when(featureStorage.readPrivate(anyString())).thenReturn(cubeBytes);

        featureService.recompute(List.of(11, 12));
        verify(eventPublisher).publishEvent(new LutCatalogChangedEvent(null, "tính lại đặc trưng màu"));

        // 11. recompute toàn lỗi -> 0 sự kiện
        Lut f3 = new Lut(); f3.setId(13); f3.setFileKey("lut/13.cube");
        when(featureLutRepo.getAdminByIds(List.of(13))).thenReturn(new ArrayList<>(List.of(f3)));
        when(featureStorage.readPrivate("lut/13.cube")).thenThrow(new RuntimeException("disk error"));

        featureService.recompute(List.of(13));
        verifyNoMoreInteractions(eventPublisher);
    }

    private Lut createPublishableLut(int id, String status) {
        Lut lut = new Lut();
        lut.setId(id);
        lut.setStatus(status);
        lut.setCreatorId(3);
        lut.setTitle("Title " + id);
        lut.setDescription("Desc " + id);
        lut.setStyle("am-ap");
        lut.setCoverUrl("http://cover.jpg");
        lut.setBeforeUrl("http://before.jpg");
        lut.setAfterUrl("http://after.jpg");
        lut.setPreviewType("BEFORE_AFTER");
        lut.setFileKey("lut/" + id + "/uuid.cube");
        lut.setTags(List.of("t1", "t2", "t3"));
        lut.setCategories(List.of("cat1"));
        return lut;
    }
}
