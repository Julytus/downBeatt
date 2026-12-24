package vn.aeoc.business.lut.service;

import org.junit.jupiter.api.Test;
import vn.aeoc.base.config.extention.paging.Pageable;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.business.lut.constant.LutSort;
import vn.aeoc.business.lut.repository.LutCategoryRepository;
import vn.aeoc.business.lut.repository.LutColorFeatureRepository;
import vn.aeoc.business.lut.repository.LutRepository;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.lut.LutCategory;
import vn.aeoc.entity.data.mysql.lut.LutTag;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class LutServiceTest {
    private final LutRepository lutRepository=mock(LutRepository.class);
    private final LutCategoryRepository categoryRepository=mock(LutCategoryRepository.class);
    private final LutColorFeatureRepository colorFeatureRepository=mock(LutColorFeatureRepository.class);
    // Chạy list + count ngay trên luồng test thay cho dbExecutor.
    private final QueryExecutor queryExecutor=new QueryExecutor(Runnable::run);
    private final LutService service=new LutService(lutRepository,categoryRepository,colorFeatureRepository,queryExecutor);

    @Test void TC43_detailMissingStopsBeforeMetadataQueries() {
        when(lutRepository.getPublishedBySlug("x")).thenReturn(null);
        AppException e=catchThrowableOfType(() -> service.get("x"),AppException.class);
        assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND); assertThat(e.getMessage()).isEqualTo("Không tìm thấy LUT");
        verify(lutRepository,never()).getTagsByLutIds(any()); verifyNoInteractions(categoryRepository);
    }
    @Test void TC44_relatedMissingDoesNotQueryCandidates() {
        when(lutRepository.getPublishedBySlug("x")).thenReturn(null);
        AppException e=catchThrowableOfType(() -> service.related("x",1,12),AppException.class);
        assertThat(e.getMessage()).isEqualTo("Không tìm thấy LUT"); verify(lutRepository,never()).relatedPublished(any(),any());
    }
    @Test void TC45_enrichesWholePageInTwoBatchCalls() {
        Lut one=lut(1),two=lut(2),three=lut(3);
        when(lutRepository.searchPublished(anyList(),any(),any(),any(),any())).thenReturn(List.of(one,two,three));
        when(lutRepository.countPublished(anyList(),any(),any())).thenReturn(3L);
        when(lutRepository.getTagsByLutIds(List.of(1,2,3))).thenReturn(List.of(tag(1,"film"),tag(3,"warm")));
        when(categoryRepository.getActiveSlugsByLutIds(List.of(1,2,3))).thenReturn(Map.of(1,List.of("film"),3,List.of("warm")));
        var page=service.list(null,null,null,null,null,1,12);
        assertThat(page.getItems().get(1).getTags()).isEmpty(); assertThat(page.getItems().get(1).getCategories()).isEmpty();
        verify(lutRepository,times(1)).getTagsByLutIds(List.of(1,2,3));
        verify(categoryRepository,times(1)).getActiveSlugsByLutIds(List.of(1,2,3));
    }
    @Test void TC45_emptyPageSkipsMetadataQueries() {
        when(lutRepository.searchPublished(anyList(),any(),any(),any(),any())).thenReturn(List.of());
        when(lutRepository.countPublished(anyList(),any(),any())).thenReturn(0L);
        service.list(null,null,null,null,null,1,12);
        verify(lutRepository,never()).getTagsByLutIds(any()); verifyNoInteractions(categoryRepository);
    }
    @Test void TC46_suggestClampsLimitAndUsesPopularForBlankQuery() {
        service.suggest(null,null); service.suggest("  ",50); service.suggest("kodak",2);
        var captor=org.mockito.ArgumentCaptor.forClass(Pageable.class);
        verify(lutRepository,times(2)).searchPublished(eq(List.of()),isNull(),isNull(),eq(LutSort.POPULAR),captor.capture());
        assertThat(captor.getAllValues().stream().map(Pageable::getLimit)).containsExactly(4,10);
        verify(lutRepository).searchPublished(eq(List.of("kodak")),isNull(),isNull(),eq(LutSort.RELEVANCE),argThat(p->p.getLimit()==2));
    }
    @Test void TC47_missingCategoryUsesContractError() {
        when(categoryRepository.getActiveBySlug("tet")).thenReturn(null);
        com.github.benmanes.caffeine.cache.Cache<String,List<LutCategory>> cache=com.github.benmanes.caffeine.cache.Caffeine.newBuilder().build();
        AppException e=catchThrowableOfType(() -> new LutCategoryService(categoryRepository,cache,queryExecutor).getPublic("tet"),AppException.class);
        assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND); assertThat(e.getMessage()).isEqualTo("Không tìm thấy danh mục");
    }
    @Test void TC48_categoryListIsCachedForRepeatedCalls() {
        var repo=mock(LutCategoryRepository.class); com.github.benmanes.caffeine.cache.Cache<String,List<LutCategory>> cache=com.github.benmanes.caffeine.cache.Caffeine.newBuilder().build();
        var categories=List.of(new LutCategory()); when(repo.getActive()).thenReturn(categories);
        var categoryService=new LutCategoryService(repo,cache,queryExecutor);
        assertThat(categoryService.listPublic()).isEqualTo(categoryService.listPublic()).isSameAs(categories);
        verify(repo,times(1)).getActive();
    }
    @Test
    void TC15_relatedPublishedAndFallbackRules() {
        // (1) countSimilarPublished = 35, similarPublished returns item with similarity 0.857412
        Lut base = new Lut();
        base.setId(1);
        base.setSlug("noir");
        when(lutRepository.getPublishedBySlug("noir")).thenReturn(base);
        when(lutRepository.countSimilarPublished(1)).thenReturn(35L);

        Lut item = new Lut();
        item.setId(26);
        item.setSlug("chi-than");
        item.setSimilarity(0.857412);
        when(lutRepository.similarPublished(eq(1), any())).thenReturn(List.of(item));

        var res1 = service.related("noir", 1, 12);
        assertThat(res1.getTotal()).isEqualTo(35L);
        assertThat(res1.getItems()).hasSize(1);
        assertThat(res1.getItems().get(0).getSimilarity()).isEqualTo(0.8574);
        verify(lutRepository, never()).relatedPublished(any(), any());
        verify(lutRepository, never()).countRelatedPublished(any());

        // (2) countSimilarPublished = 0 -> uses relatedPublished / countRelatedPublished, item has no similarity
        Lut base2 = new Lut();
        base2.setId(2);
        base2.setSlug("empty-sim");
        when(lutRepository.getPublishedBySlug("empty-sim")).thenReturn(base2);
        when(lutRepository.countSimilarPublished(2)).thenReturn(0L);

        Lut fallbackItem = new Lut();
        fallbackItem.setId(30);
        fallbackItem.setSlug("fallback-item");
        when(lutRepository.relatedPublished(eq(base2), any())).thenReturn(List.of(fallbackItem));
        when(lutRepository.countRelatedPublished(2)).thenReturn(1L);

        var res2 = service.related("empty-sim", 1, 12);
        assertThat(res2.getTotal()).isEqualTo(1L);
        assertThat(res2.getItems()).hasSize(1);
        assertThat(res2.getItems().get(0).getSimilarity()).isNull();
        verify(lutRepository).relatedPublished(eq(base2), any());
        verify(lutRepository).countRelatedPublished(2);

        // (3) slug không có -> DATA_NOT_FOUND, no related queries called
        when(lutRepository.getPublishedBySlug("missing")).thenReturn(null);
        AppException e = catchThrowableOfType(() -> service.related("missing", 1, 12), AppException.class);
        assertThat(e.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
        assertThat(e.getMessage()).isEqualTo("Không tìm thấy LUT");
    }

    private static Lut lut(int id){Lut l=new Lut();l.setId(id);return l;}
    private static LutTag tag(int id,String value){LutTag t=new LutTag();t.setLutId(id);t.setTag(value);return t;}
}
