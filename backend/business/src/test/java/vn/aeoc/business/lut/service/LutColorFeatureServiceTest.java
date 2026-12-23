package vn.aeoc.business.lut.service;

import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.service.FileStorageService;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.lut.repository.LutColorFeatureRepository;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class LutColorFeatureServiceTest {

    private final LutColorFeatureRepository colorFeatureRepository = mock(LutColorFeatureRepository.class);
    private final LutRepository lutRepository = mock(LutRepository.class);
    private final FileStorageService fileStorageService = mock(FileStorageService.class);
    private final org.springframework.context.ApplicationEventPublisher eventPublisher = mock(org.springframework.context.ApplicationEventPublisher.class);
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);

    private final LutColorFeatureService service = new LutColorFeatureService(
            colorFeatureRepository,
            lutRepository,
            fileStorageService,
            queryExecutor,
            eventPublisher
    );

    private static byte[] createIdentityCubeBytes(int n) {
        StringBuilder sb = new StringBuilder();
        sb.append("TITLE \"Identity\"\nLUT_3D_SIZE ").append(n).append("\n");
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    double valR = (double) r / (n - 1);
                    double valG = (double) g / (n - 1);
                    double valB = (double) b / (n - 1);
                    sb.append(String.format(Locale.ROOT, "%.6f %.6f %.6f\n", valR, valG, valB));
                }
            }
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static Lut createLut(int id, String fileKey) {
        Lut lut = new Lut();
        lut.setId(id);
        lut.setSlug("lut-" + id);
        lut.setTitle("LUT " + id);
        lut.setFileKey(fileKey);
        return lut;
    }

    @Test
    void tc07_recomputeCheckIdsFirstAndIsolateErrors() {
        Lut lut1 = createLut(1, "key1.cube");
        Lut lut2 = createLut(2, null);
        Lut lut3 = createLut(3, "key3.cube");
        Lut lut4 = createLut(4, "key4.cube");

        when(fileStorageService.readPrivate("key1.cube")).thenReturn(createIdentityCubeBytes(17));
        when(fileStorageService.readPrivate("key3.cube")).thenThrow(new RuntimeException("MinIO error"));
        when(fileStorageService.readPrivate("key4.cube")).thenReturn("corrupt content".getBytes(StandardCharsets.UTF_8));

        // (a) recompute([1, 999])
        when(lutRepository.getAdminByIds(List.of(1, 999))).thenReturn(new ArrayList<>(List.of(lut1)));
        AppException e = catchThrowableOfType(() -> service.recompute(List.of(1, 999)), AppException.class);
        assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
        assertThat(e.getMessage()).isEqualTo("Không tìm thấy LUT");
        verify(fileStorageService, never()).readPrivate(any());
        verify(colorFeatureRepository, never()).upsert(any());

        // (b) recompute([1, 2, 3, 4])
        when(lutRepository.getAdminByIds(List.of(1, 2, 3, 4)))
                .thenReturn(new ArrayList<>(List.of(lut1, lut2, lut3, lut4)));
        when(colorFeatureRepository.getByLutIds(anyList())).thenReturn(List.of());

        List<Lut> result = service.recompute(List.of(1, 2, 3, 4));

        assertThat(result).hasSize(4);
        // 1: colorFeature identity, upsert called once
        assertThat(result.get(0).getId()).isEqualTo(1);
        assertThat(result.get(0).getColorFeature()).isNotNull();
        assertThat(result.get(0).getFeatureError()).isNull();
        verify(colorFeatureRepository, times(1)).upsert(any());

        // 2: LUT chưa có file .cube
        assertThat(result.get(1).getId()).isEqualTo(2);
        assertThat(result.get(1).getFeatureError()).isEqualTo("LUT chưa có file .cube");

        // 3: Không đọc được file .cube
        assertThat(result.get(2).getId()).isEqualTo(3);
        assertThat(result.get(2).getFeatureError()).isEqualTo("Không đọc được file .cube");

        // 4: message LUT_FILE_INVALID
        assertThat(result.get(3).getId()).isEqualTo(4);
        assertThat(result.get(3).getFeatureError()).startsWith("File .cube không hợp lệ");
    }

    @Test
    void tc08_recomputeEmptyListProcessesAllWithFile() {
        Lut lut1 = createLut(1, "key1.cube");
        Lut lut2 = createLut(2, "key2.cube");
        Lut lut3 = createLut(3, "key3.cube");

        when(lutRepository.getWithFile()).thenReturn(new ArrayList<>(List.of(lut1, lut2, lut3)));
        when(fileStorageService.readPrivate(anyString())).thenReturn(createIdentityCubeBytes(17));
        when(colorFeatureRepository.getByLutIds(anyList())).thenReturn(List.of());

        List<Lut> result = service.recompute(List.of());

        assertThat(result).hasSize(3);
        verify(lutRepository).getWithFile();
        verify(fileStorageService, times(3)).readPrivate(anyString());
        verify(colorFeatureRepository, times(3)).upsert(any());
    }
}
