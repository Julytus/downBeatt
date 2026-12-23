package vn.aeoc.business.lut.service;

import org.junit.jupiter.api.Test;
import vn.aeoc.authenticate.service.FileStorageService;
import vn.aeoc.business.lut.repository.LutColorFeatureRepository;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.entity.data.mysql.lut.Lut;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class LutColorFeatureBootstrapTest {

    private final LutRepository lutRepository = mock(LutRepository.class);
    private final LutColorFeatureRepository colorFeatureRepository = mock(LutColorFeatureRepository.class);
    private final LutColorFeatureService colorFeatureService = mock(LutColorFeatureService.class);
    private final FileStorageService fileStorageService = mock(FileStorageService.class);

    private final LutColorFeatureBootstrap bootstrap = new LutColorFeatureBootstrap(
            lutRepository,
            colorFeatureRepository,
            colorFeatureService,
            fileStorageService
    );

    private static Lut createLut(int id, String slug, String fileKey) {
        Lut lut = new Lut();
        lut.setId(id);
        lut.setSlug(slug);
        lut.setFileKey(fileKey);
        return lut;
    }

    @Test
    void tc09_bootstrapOnlyComputesMissingAndHandlesErrors() {
        Lut lut1 = createLut(1, "lut-1", "key1.cube");
        Lut lut2 = createLut(2, "lut-2", "key2.cube");
        Lut lut3 = createLut(3, "lut-3", "key3.cube");

        when(lutRepository.getWithFile()).thenReturn(List.of(lut1, lut2, lut3));
        // id 1 already has feature
        when(colorFeatureRepository.getLutIdsWithFeature()).thenReturn(List.of(1));

        // lut 2 succeeds
        when(fileStorageService.readPrivate("key2.cube")).thenReturn(new byte[]{1, 2, 3});
        // lut 3 fails
        when(fileStorageService.readPrivate("key3.cube")).thenThrow(new RuntimeException("MinIO error"));

        // Lần 1: computeOnStartup = true
        bootstrap.setComputeOnStartup(true);
        bootstrap.onApplicationReady();

        // Đọc đúng 2 LUT (lut2 and lut3)
        verify(fileStorageService, times(1)).readPrivate("key2.cube");
        verify(fileStorageService, times(1)).readPrivate("key3.cube");
        verify(fileStorageService, never()).readPrivate("key1.cube");
        // computeAndSave called 1 time (only for lut2)
        verify(colorFeatureService, times(1)).computeAndSave(eq(2), any());

        // Lần 2: computeOnStartup = false
        clearInvocations(lutRepository, colorFeatureRepository, colorFeatureService, fileStorageService);
        bootstrap.setComputeOnStartup(false);
        bootstrap.onApplicationReady();

        verifyNoInteractions(lutRepository);
        verifyNoInteractions(fileStorageService);
        verifyNoInteractions(colorFeatureService);
    }
}
