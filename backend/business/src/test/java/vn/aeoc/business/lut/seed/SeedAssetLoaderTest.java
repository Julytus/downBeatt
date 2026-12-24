package vn.aeoc.business.lut.seed;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.io.ClassPathResource;
import vn.aeoc.authenticate.service.FileStorageService;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(OutputCaptureExtension.class)
class SeedAssetLoaderTest {

    private final FileStorageService fileStorageService = mock(FileStorageService.class);
    private final LutRepository lutRepository = mock(LutRepository.class);
    private final ObjectMapper objectMapper = new ObjectMapper();

    private SeedAssetLoader loader;
    private final Map<Integer, Lut> mockLuts = new HashMap<>();

    @BeforeEach
    void setUp() throws Exception {
        loader = new SeedAssetLoader(fileStorageService, lutRepository, objectMapper);
        loader.setEnabled(true);

        when(fileStorageService.publicBucket()).thenReturn("downbeat-public");

        ClassPathResource res = new ClassPathResource("seed/kho-lut/luts.json");
        JsonNode root = objectMapper.readTree(res.getInputStream());
        JsonNode luts = root.get("luts");

        mockLuts.clear();
        for (JsonNode node : luts) {
            int id = Integer.parseInt(node.get("id").asText());
            String slug = node.get("slug").asText();
            String title = node.get("title").asText();
            boolean isVideo = List.of(2, 14, 23, 27).contains(id);

            Lut lut = new Lut();
            lut.setId(id);
            lut.setSlug(slug);
            lut.setTitle(title);
            lut.setFileKey("lut/" + slug + ".cube");
            lut.setCoverUrl("http://localhost:9020/downbeat-public/lut/" + slug + "/cover.jpg");
            if (isVideo) {
                lut.setPreviewType("VIDEO");
                lut.setBeforeUrl(null);
                lut.setAfterUrl(null);
                lut.setPreviewVideoUrl("http://localhost:9020/downbeat-public/lut/" + slug + "/preview.mp4");
            } else {
                lut.setPreviewType("BEFORE_AFTER");
                lut.setBeforeUrl("http://localhost:9020/downbeat-public/lut/" + slug + "/before.jpg");
                lut.setAfterUrl("http://localhost:9020/downbeat-public/lut/" + slug + "/after.jpg");
                lut.setPreviewVideoUrl(null);
            }
            mockLuts.put(id, lut);
        }

        when(lutRepository.getById(anyInt())).thenAnswer(invocation -> {
            Integer id = invocation.getArgument(0);
            return mockLuts.get(id);
        });
    }

    @Test
    @DisplayName("TC-09: Loader: đủ object thì không đẩy gì")
    void tc09_allObjectsExistNoUpload(CapturedOutput output) {
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.existsPublic(anyString())).thenReturn(true);

        loader.onApplicationReady();

        verify(fileStorageService, never()).putPublic(anyString(), any(), anyLong(), anyString());
        verify(fileStorageService, never()).putPrivate(anyString(), any(), anyString());
        assertThat(output.getAll()).contains("38 LUT, đã có 148 object, đã nạp 0 object, bỏ qua 0 LUT, lỗi 0 LUT");
    }

    @Test
    @DisplayName("TC-10: Loader: chỉ đẩy object thiếu, đúng khoá và content-type")
    void tc10_uploadOnlyMissingObjects(CapturedOutput output) {
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.existsPublic(anyString())).thenReturn(true);

        when(fileStorageService.existsPublic("lut/xanh-dien-anh/cover.jpg")).thenReturn(false);
        when(fileStorageService.existsPrivate("lut/xanh-dien-anh.cube")).thenReturn(false);

        loader.onApplicationReady();

        verify(fileStorageService, times(1)).putPublic(eq("lut/xanh-dien-anh/cover.jpg"), any(InputStream.class), anyLong(), eq("image/jpeg"));

        ArgumentCaptor<byte[]> cubeCaptor = ArgumentCaptor.forClass(byte[].class);
        verify(fileStorageService, times(1)).putPrivate(eq("lut/xanh-dien-anh.cube"), cubeCaptor.capture(), eq("text/plain"));
        assertThat(cubeCaptor.getValue().length).isEqualTo(970341);

        assertThat(output.getAll()).contains("đã nạp 2 object");
    }

    @Test
    @DisplayName("TC-11: Loader: LUT video đẩy video đúng nguồn")
    void tc11_videoLutUploadsVideoOnly(CapturedOutput output) {
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.existsPublic(anyString())).thenReturn(true);

        when(fileStorageService.existsPublic("lut/chuan-dien-anh/preview.mp4")).thenReturn(false);

        loader.onApplicationReady();

        ArgumentCaptor<Long> sizeCaptor = ArgumentCaptor.forClass(Long.class);
        verify(fileStorageService, times(1)).putPublic(
                eq("lut/chuan-dien-anh/preview.mp4"),
                any(InputStream.class),
                sizeCaptor.capture(),
                eq("video/mp4")
        );
        assertThat(sizeCaptor.getValue()).isEqualTo(515198L);

        verify(fileStorageService, never()).existsPublic("lut/chuan-dien-anh/before.jpg");
        verify(fileStorageService, never()).existsPublic("lut/chuan-dien-anh/after.jpg");
    }

    @Test
    @DisplayName("TC-12: Loader: khoá lấy từ URL, bỏ trường đã thay bằng ảnh upload")
    void tc12_customUploadedUrlIgnored() {
        when(fileStorageService.existsPrivate(anyString())).thenReturn(false);
        when(fileStorageService.existsPublic(anyString())).thenReturn(false);

        Lut lut1 = mockLuts.get(1);
        lut1.setCoverUrl("http://localhost:9020/downbeat-public/2026/11/14/abc.jpg");

        loader.onApplicationReady();

        verify(fileStorageService, times(1)).putPublic(eq("lut/xanh-dien-anh/before.jpg"), any(InputStream.class), anyLong(), eq("image/jpeg"));
        verify(fileStorageService, times(1)).putPublic(eq("lut/xanh-dien-anh/after.jpg"), any(InputStream.class), anyLong(), eq("image/jpeg"));
        verify(fileStorageService, times(1)).putPrivate(eq("lut/xanh-dien-anh.cube"), any(), eq("text/plain"));

        verify(fileStorageService, never()).putPublic(eq("lut/xanh-dien-anh/cover.jpg"), any(InputStream.class), anyLong(), anyString());
        verify(fileStorageService, never()).putPublic(contains("abc.jpg"), any(InputStream.class), anyLong(), anyString());
    }

    @Test
    @DisplayName("TC-13: Loader: LUT bị xoá khỏi DB thì bỏ qua")
    void tc13_deletedLutSkipped(CapturedOutput output) {
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.existsPublic(anyString())).thenReturn(true);

        when(lutRepository.getById(37)).thenReturn(null);

        loader.onApplicationReady();

        verify(fileStorageService, never()).existsPrivate(contains("thu-nghiem-nhap"));
        verify(fileStorageService, never()).existsPublic(contains("thu-nghiem-nhap"));
        assertThat(output.getAll()).contains("bỏ qua 1 LUT");
    }

    @Test
    @DisplayName("TC-14: Loader: tắt thì không làm gì")
    void tc14_disabledDoesNothing() {
        loader.setEnabled(false);
        loader.onApplicationReady();

        verifyNoInteractions(fileStorageService);
        verifyNoInteractions(lutRepository);
    }

    @Test
    @DisplayName("TC-15: Loader: MinIO lỗi không làm hỏng khởi động")
    void tc15_minioErrorDoesNotCrashStartup(CapturedOutput output) {
        doThrow(new RuntimeException("Connection refused")).when(fileStorageService).ensureBucket();

        assertThatCode(() -> loader.onApplicationReady()).doesNotThrowAnyException();
        assertThat(output.getAll()).contains("Nạp dữ liệu mẫu MinIO thất bại");
    }

    @Test
    @DisplayName("TC-15 (existsPublic failure): Loader: MinIO lỗi không làm hỏng khởi động")
    void tc15_existsPublicFailureDoesNotCrashStartup(CapturedOutput output) {
        when(fileStorageService.existsPrivate(anyString())).thenReturn(true);
        when(fileStorageService.existsPublic(anyString())).thenThrow(new RuntimeException("Connection refused"));

        assertThatCode(() -> loader.onApplicationReady()).doesNotThrowAnyException();
        assertThat(output.getAll()).contains("Nạp dữ liệu mẫu MinIO thất bại");
    }
}
