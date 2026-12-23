package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import vn.aeoc.base.config.extention.paging.Page;
import vn.aeoc.base.config.extention.paging.Pageable;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.recommend.repository.RecEvalRunRepository;
import vn.aeoc.entity.data.mysql.recommend.RecEvalRun;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

public class RecEvalRunServiceTest {

    private RecEvalRunRepository repository;
    private RecEvalRunService service;

    @BeforeEach
    void setUp() {
        repository = mock(RecEvalRunRepository.class);
        QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
        service = new RecEvalRunService(repository, queryExecutor);
    }

    @Test
    void test_TC11_RecEvalRunService_ListNormalization() {
        when(repository.list(any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any())).thenReturn(0L);

        // 1. null, null -> page 1, limit 20
        ArgumentCaptor<Pageable> captor1 = ArgumentCaptor.forClass(Pageable.class);
        service.list(null, null, null, null);
        verify(repository).list(isNull(), isNull(), captor1.capture());
        assertThat(captor1.getValue().getPage()).isEqualTo(1);
        assertThat(captor1.getValue().getLimit()).isEqualTo(20);

        // 2. 0, 0 -> page 1, limit 20
        reset(repository);
        when(repository.list(any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any())).thenReturn(0L);
        ArgumentCaptor<Pageable> captor2 = ArgumentCaptor.forClass(Pageable.class);
        service.list(null, null, 0, 0);
        verify(repository).list(isNull(), isNull(), captor2.capture());
        assertThat(captor2.getValue().getPage()).isEqualTo(1);
        assertThat(captor2.getValue().getLimit()).isEqualTo(20);

        // 3. limit 500 -> limit 100
        reset(repository);
        when(repository.list(any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any())).thenReturn(0L);
        ArgumentCaptor<Pageable> captor3 = ArgumentCaptor.forClass(Pageable.class);
        service.list(null, null, 1, 500);
        verify(repository).list(isNull(), isNull(), captor3.capture());
        assertThat(captor3.getValue().getLimit()).isEqualTo(100);

        // 4. page 3, limit 3 -> page 3, limit 3
        reset(repository);
        when(repository.list(any(), any(), any())).thenReturn(List.of());
        when(repository.count(any(), any())).thenReturn(0L);
        ArgumentCaptor<Pageable> captor4 = ArgumentCaptor.forClass(Pageable.class);
        service.list(null, null, 3, 3);
        verify(repository).list(isNull(), isNull(), captor4.capture());
        assertThat(captor4.getValue().getPage()).isEqualTo(3);
        assertThat(captor4.getValue().getLimit()).isEqualTo(3);
    }

    @Test
    void test_TC11_RecEvalRunService_GetNotFound() {
        // get(null)
        assertThatThrownBy(() -> service.get(null))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> {
                    AppException ae = (AppException) ex;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(ae.getMessage()).isEqualTo("Không tìm thấy lần chạy đánh giá");
                });

        // get(999) -> null
        when(repository.getById(999)).thenReturn(null);
        assertThatThrownBy(() -> service.get(999))
                .isInstanceOf(AppException.class)
                .satisfies(ex -> {
                    AppException ae = (AppException) ex;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(ae.getMessage()).isEqualTo("Không tìm thấy lần chạy đánh giá");
                });

        // get(1) -> found
        RecEvalRun found = new RecEvalRun();
        found.setId(1);
        found.setAlgorithm("random");
        when(repository.getById(1)).thenReturn(found);
        RecEvalRun result = service.get(1);
        assertThat(result).isNotNull();
        assertThat(result.getId()).isEqualTo(1);
    }

    @Test
    void test_TC11_RecEvalRunService_SaveBatch() {
        List<RecEvalRun> runs = List.of(new RecEvalRun(), new RecEvalRun());
        service.saveBatch(runs);
        verify(repository, times(1)).insertAll(runs);

        // Rỗng
        service.saveBatch(List.of());
        verify(repository, times(1)).insertAll(any());
    }
}
