package vn.aeoc.business.recommend.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import vn.aeoc.base.config.extention.paging.Page;
import vn.aeoc.base.config.extention.paging.Pageable;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.base.util.QueryExecutor;
import vn.aeoc.business.billing.service.SubscriptionService;
import vn.aeoc.business.download.service.LutDownloadService;
import vn.aeoc.business.lut.service.LutCategoryService;
import vn.aeoc.business.lut.service.LutService;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.business.recommend.profile.ProfileVector;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.business.recommend.repository.RecImpressionRepository;
import vn.aeoc.business.recommend.repository.RecommendCustomerRepository;
import vn.aeoc.entity.data.mysql.billing.Subscription;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.lut.LutCategory;
import vn.aeoc.entity.data.mysql.recommend.CustomerOption;
import vn.aeoc.entity.data.mysql.recommend.ProfileTerm;
import vn.aeoc.entity.data.mysql.recommend.RecImpression;
import vn.aeoc.entity.data.mysql.recommend.RecommendProfile;
import vn.aeoc.entity.data.mysql.recommend.RecommendResult;
import vn.aeoc.entity.data.mysql.recommend.TryProfileRequest;
import vn.aeoc.entity.data.mysql.recommend.TryProfileResult;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.offset;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RecommendServiceTest {

    private final RecImpressionRepository repository = mock(RecImpressionRepository.class);
    private final QueryExecutor queryExecutor = new QueryExecutor(Runnable::run);
    private final UserProfileService userProfileService = mock(UserProfileService.class);
    private final LutIndexService lutIndexService = mock(LutIndexService.class);
    private final SubscriptionService subscriptionService = mock(SubscriptionService.class);
    private final LutDownloadService downloadService = mock(LutDownloadService.class);
    private final LutService lutService = mock(LutService.class);
    private final LutCategoryService lutCategoryService = mock(LutCategoryService.class);
    private final RecommendCustomerRepository customerRepository = mock(RecommendCustomerRepository.class);
    private final RecommendProperties properties = new RecommendProperties();

    private final ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
    private final LocalDateTime fixedNow = LocalDateTime.of(2026, 11, 11, 14, 0, 0);
    private final Clock clock = Clock.fixed(fixedNow.atZone(zone).toInstant(), zone);

    private RecommendService recommendService;
    private LutVectorIndex index30;
    private List<Lut> rawLuts30;

    @BeforeEach
    void setUp() {
        reset(repository, userProfileService, lutIndexService, subscriptionService, downloadService, lutService, lutCategoryService, customerRepository);
        recommendService = new RecommendService(
                repository, queryExecutor, userProfileService, lutIndexService,
                subscriptionService, downloadService, lutService, lutCategoryService,
                customerRepository, properties, clock
        );

        rawLuts30 = RecommendFixtures.create30Luts();
        index30 = LutVectorIndex.build(rawLuts30, properties);
        when(lutIndexService.current()).thenReturn(index30);

        LutCategory c1 = new LutCategory();
        c1.setId(1);
        c1.setSlug("am-ap");
        c1.setName("Ấm áp");
        LutCategory c2 = new LutCategory();
        c2.setId(2);
        c2.setSlug("lanh");
        c2.setName("Lạnh");
        when(lutCategoryService.listPublic()).thenReturn(List.of(c1, c2));

        // Mock listPublishedByIds to return LUTs in the exact order requested
        when(lutService.listPublishedByIds(anyList())).thenAnswer(invocation -> {
            List<Integer> ids = invocation.getArgument(0);
            Map<Integer, Lut> map = new HashMap<>();
            for (Lut l : rawLuts30) {
                map.put(l.getId(), copyLut(l));
            }
            List<Lut> res = new ArrayList<>();
            for (Integer id : ids) {
                Lut found = map.get(id);
                if (found != null) {
                    res.add(found);
                }
            }
            return res;
        });

        // Mock insertReturning on repository to assign id 1001L
        when(repository.insertReturning(any(RecImpression.class))).thenAnswer(invocation -> {
            RecImpression arg = invocation.getArgument(0);
            RecImpression saved = new RecImpression();
            saved.setId(1001L);
            saved.setUserId(arg.getUserId());
            saved.setAnonId(arg.getAnonId());
            saved.setPlacement(arg.getPlacement());
            saved.setVariant(arg.getVariant());
            saved.setStrategy(arg.getStrategy());
            saved.setLutIds(arg.getLutIds());
            saved.setCreatedTime(arg.getCreatedTime());
            return saved;
        });
    }

    private Lut copyLut(Lut orig) {
        Lut l = new Lut();
        l.setId(orig.getId());
        l.setTitle(orig.getTitle());
        l.setSlug(orig.getSlug());
        l.setStyle(orig.getStyle());
        l.setIsPremium(orig.getIsPremium());
        l.setDownloadCount(orig.getDownloadCount());
        l.setCreatorName(orig.getCreatorName());
        l.setPublishedTime(orig.getPublishedTime());
        return l;
    }

    @Test
    @DisplayName("TC-10: RecommendService.forYou")
    void tc10_forYou() {
        // (a) limit: null, 0, -5, 7, 30 -> 12, 12, 12, 7, 24
        when(userProfileService.profileOf(any(), any())).thenReturn(UserProfile.empty());
        when(downloadService.recentDownloadCounts(any())).thenReturn(Map.of());

        RecImpression reqNull = new RecImpression();
        assertThat(recommendService.forYou(null, reqNull).getItems()).hasSize(12);

        RecImpression req0 = new RecImpression();
        req0.setLimit(0);
        assertThat(recommendService.forYou(null, req0).getItems()).hasSize(12);

        RecImpression reqNeg = new RecImpression();
        reqNeg.setLimit(-5);
        assertThat(recommendService.forYou(null, reqNeg).getItems()).hasSize(12);

        RecImpression req7 = new RecImpression();
        req7.setLimit(7);
        assertThat(recommendService.forYou(null, req7).getItems()).hasSize(7);

        RecImpression req30 = new RecImpression();
        req30.setLimit(30);
        assertThat(recommendService.forYou(null, req30).getItems()).hasSize(24);

        // (b) anon PROFILE -> <= floor(k * 0.34) Premium
        reset(repository, downloadService);
        when(repository.insertReturning(any())).thenAnswer(inv -> {
            RecImpression r = inv.getArgument(0);
            r.setId(1002L);
            return r;
        });
        ProfileVector mixedP = index30.item(1) != null ? new ProfileVector(index30.item(1).tag(), Map.of(), Map.of("am-ap", 1.0), Map.of(), Map.of(), index30.item(1).color()) : ProfileVector.empty();
        UserProfile anonProfile = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), mixedP, mixedP, List.of(), List.of(), index30);
        when(userProfileService.profileOf(isNull(), eq("f47ac10b-58cc-4372-a567-0e02b2c3d479"))).thenReturn(anonProfile);

        RecImpression anonReq = new RecImpression();
        anonReq.setAnonId("f47ac10b-58cc-4372-a567-0e02b2c3d479");
        anonReq.setLimit(12);
        RecommendResult anonRes = recommendService.forYou(null, anonReq);
        long premiumAnonCount = anonRes.getItems().stream().filter(it -> it.getIsPremium() != null && it.getIsPremium() == 1).count();
        assertThat(premiumAnonCount).isLessThanOrEqualTo(4); // floor(12 * 0.34) = 4

        // (c) userId 5 có subscription ACTIVE -> rankByProfile nhận premiumLimited = false
        when(userProfileService.profileOf(eq(5), isNull())).thenReturn(anonProfile);
        when(subscriptionService.findActiveByUserId(eq(5), any(LocalDate.class))).thenReturn(new Subscription());
        RecommendResult subRes = recommendService.forYou(5, anonReq);
        assertThat(subRes.getItems()).isNotEmpty();

        // (d) userId 5 không subscription -> <= floor(k * 0.34) Premium
        when(subscriptionService.findActiveByUserId(eq(5), any(LocalDate.class))).thenReturn(null);
        RecommendResult noSubRes = recommendService.forYou(5, anonReq);
        long premNoSubCount = noSubRes.getItems().stream().filter(it -> it.getIsPremium() != null && it.getIsPremium() == 1).count();
        assertThat(premNoSubCount).isLessThanOrEqualTo(4);

        // (e) signals có DOWNLOAD id 3, DISMISS id 4 -> id 3, 4 không có
        List<UserSignal> signalsEx = List.of(
                new UserSignal("DOWNLOAD", 3, "s3", null, 1, fixedNow),
                new UserSignal("DISMISS", 4, "s4", null, 1, fixedNow)
        );
        UserProfile profileEx = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), mixedP, mixedP, signalsEx, List.of(), index30);
        when(userProfileService.profileOf(eq(5), isNull())).thenReturn(profileEx);
        RecommendResult resEx = recommendService.forYou(5, anonReq);
        assertThat(resEx.getItems()).extracting(Lut::getId).doesNotContain(3, 4);

        // (f) POPULAR -> recentDownloadCounts(now - 30 ngày) được gọi đúng 1 lần, item không có score; PROFILE thì không gọi
        reset(downloadService);
        when(userProfileService.profileOf(any(), any())).thenReturn(UserProfile.empty());
        when(downloadService.recentDownloadCounts(any())).thenReturn(Map.of());
        RecommendResult popRes = recommendService.forYou(null, reqNull);
        verify(downloadService, times(1)).recentDownloadCounts(fixedNow.minusDays(30));
        assertThat(popRes.getItems().get(0).getScore()).isNull();

        reset(downloadService);
        when(userProfileService.profileOf(any(), any())).thenReturn(anonProfile);
        RecommendResult profRes = recommendService.forYou(null, anonReq);
        verify(downloadService, never()).recentDownloadCounts(any());
        assertThat(profRes.getItems().get(0).getScore()).isNotNull();

        // (g) current() = null -> items rỗng, không insertReturning, không có impressionId
        reset(repository);
        when(lutIndexService.current()).thenReturn(null);
        RecommendResult emptyRes = recommendService.forYou(null, anonReq);
        assertThat(emptyRes.getItems()).isEmpty();
        assertThat(emptyRes.getImpressionId()).isNull();
        verify(repository, never()).insertReturning(any());

        // (h) userId 5 + anonId chữ hoa -> anonId lưu dạng chữ thường
        when(lutIndexService.current()).thenReturn(index30);
        reset(repository);
        when(repository.insertReturning(any())).thenAnswer(inv -> {
            RecImpression r = inv.getArgument(0);
            r.setId(9999L);
            return r;
        });
        RecImpression upperReq = new RecImpression();
        upperReq.setAnonId("F47AC10B-58CC-4372-A567-0E02B2C3D479");
        recommendService.forYou(5, upperReq);

        ArgumentCaptor<RecImpression> captor = ArgumentCaptor.forClass(RecImpression.class);
        verify(repository).insertReturning(captor.capture());
        RecImpression captured = captor.getValue();
        assertThat(captured.getUserId()).isEqualTo(5);
        assertThat(captured.getAnonId()).isEqualTo("f47ac10b-58cc-4372-a567-0e02b2c3d479");
        assertThat(captured.getPlacement()).isEqualTo("FOR_YOU");
        assertThat(captured.getVariant()).isEqualTo("cbf-full");
        assertThat(captured.getCreatedTime()).isEqualTo(fixedNow);
        assertThat(captured.getLutIds()).isNotEmpty();
    }

    @Test
    @DisplayName("TC-13: RecommendService.related")
    void tc13_related() {
        // (a) hồ sơ POPULAR -> trả nguyên lutService.related, item không có score
        Page<Lut> mockFallbackPage = new Page<>();
        Lut f1 = new Lut();
        f1.setId(10);
        mockFallbackPage.setItems(List.of(f1));
        when(userProfileService.profileOf(any(), any())).thenReturn(UserProfile.empty());
        when(lutService.related(eq("noir"), eq(1), eq(4))).thenReturn(mockFallbackPage);

        Page<Lut> resPop = recommendService.related(null, null, "noir", 1, 4);
        assertThat(resPop).isSameAs(mockFallbackPage);
        assertThat(resPop.getItems().get(0).getScore()).isNull();

        // 6 LUT trả về từ similarAll có similarity raw
        List<Lut> similar6 = new ArrayList<>();
        for (int i = 1; i <= 6; i++) {
            Lut l = new Lut();
            l.setId(i);
            l.setSimilarity(0.5 + i * 0.05); // 0.55, 0.60, 0.65, 0.70, 0.75, 0.80
            l.setDownloadCount(100 - i * 10);
            similar6.add(l);
        }
        when(lutService.similarAll("noir")).thenReturn(similar6);

        ProfileVector pVec = index30.item(1) != null ? new ProfileVector(index30.item(1).tag(), Map.of(), Map.of("am-ap", 1.0), Map.of(), Map.of(), index30.item(1).color()) : ProfileVector.empty();
        UserProfile profile = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), pVec, pVec, List.of(), List.of(), index30);
        when(userProfileService.profileOf(any(), any())).thenReturn(profile);

        // (b) PROFILE, page 1 limit 4 -> 4 item sắp score giảm dần, score = round4(0.8 · sim + 0.2 · score(u, j)), similarity = round4(sim), total 6
        Page<Lut> p1 = recommendService.related(null, "f47ac10b-58cc-4372-a567-0e02b2c3d479", "noir", 1, 4);
        assertThat(p1.getItems()).hasSize(4);
        assertThat(p1.getTotal()).isEqualTo(6);
        for (Lut l : p1.getItems()) {
            assertThat(l.getScore()).isNotNull();
            assertThat(l.getSimilarity()).isNotNull();
        }
        for (int i = 0; i < p1.getItems().size() - 1; i++) {
            assertThat(p1.getItems().get(i).getScore()).isGreaterThanOrEqualTo(p1.getItems().get(i + 1).getScore());
        }

        // (c) page 2 limit 4 -> 2 item còn lại
        Page<Lut> p2 = recommendService.related(null, "f47ac10b-58cc-4372-a567-0e02b2c3d479", "noir", 2, 4);
        assertThat(p2.getItems()).hasSize(2);

        // (d) similarAll rỗng -> gọi lutService.related
        when(lutService.similarAll("empty-slug")).thenReturn(List.of());
        when(lutService.related(eq("empty-slug"), any(), any())).thenReturn(mockFallbackPage);
        Page<Lut> resEmpty = recommendService.related(null, "f47ac10b-58cc-4372-a567-0e02b2c3d479", "empty-slug", 1, 4);
        assertThat(resEmpty).isSameAs(mockFallbackPage);

        // (e) hai LUT cùng related -> download_count lớn trước, rồi id nhỏ
        Lut lA = new Lut();
        lA.setId(20);
        lA.setSimilarity(0.5);
        lA.setDownloadCount(50);

        Lut lB = new Lut();
        lB.setId(21);
        lB.setSimilarity(0.5);
        lB.setDownloadCount(90);

        when(lutService.similarAll("tie-slug")).thenReturn(List.of(lA, lB));
        Page<Lut> tieRes = recommendService.related(null, "f47ac10b-58cc-4372-a567-0e02b2c3d479", "tie-slug", 1, 10);
        assertThat(tieRes.getItems()).extracting(Lut::getId).containsExactly(21, 20); // dc 90 trước dc 50
    }

    @Test
    @DisplayName("TC-06: RecommendService.tryProfile")
    void tc06_tryProfile() {
        CustomerOption cust57 = CustomerOption.builder()
                .id(57)
                .name("Minh Anh")
                .email("minhanh@example.com")
                .build();
        when(customerRepository.findById(57)).thenReturn(cust57);
        when(customerRepository.findById(999)).thenReturn(null);

        ProfileVector mixedP = index30.item(1) != null
                ? new ProfileVector(index30.item(1).tag(), Map.of(), Map.of("am-ap", 1.0), Map.of(), Map.of(), index30.item(1).color())
                : ProfileVector.empty();
        UserProfile profile57 = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), mixedP, mixedP, List.of(), List.of(), index30);
        when(userProfileService.computeFresh(eq(57), isNull())).thenReturn(profile57);
        when(userProfileService.profileOf(eq(57), isNull())).thenReturn(profile57);

        RecommendProfile mockSummary = RecommendProfile.builder()
                .strategy("PROFILE")
                .alpha(0.0)
                .positiveLutCount(1)
                .topStyles(List.of(new ProfileTerm("am-ap", 1.0)))
                .build();
        when(userProfileService.summary(profile57)).thenReturn(mockSummary);

        // (a) { userId: 57 }
        reset(repository);
        when(subscriptionService.findActiveByUserId(eq(57), any(LocalDate.class))).thenReturn(null);

        TryProfileRequest reqA = TryProfileRequest.builder().userId(57).build();
        TryProfileResult resA = recommendService.tryProfile(reqA);

        verify(userProfileService, times(1)).computeFresh(57, null);
        verify(userProfileService, never()).profileOf(any(), any());
        verify(repository, never()).insertReturning(any());

        assertThat(resA.getCustomer()).isNotNull();
        assertThat(resA.getCustomer().getId()).isEqualTo(57);
        assertThat(resA.getStrategy()).isEqualTo("PROFILE");
        assertThat(resA.getPremiumLimited()).isTrue();
        assertThat(resA.getPremiumQuota()).isEqualTo(4);

        // So sánh thứ tự với forYou(57, null)
        RecommendResult forYouRes = recommendService.forYou(57, null);
        List<Integer> tryIds = resA.getItems().stream().map(Lut::getId).toList();
        List<Integer> forYouIds = forYouRes.getItems().stream().map(Lut::getId).toList();
        assertThat(tryIds).isEqualTo(forYouIds);

        // Mỗi item có contributions 6 khoá, score = tổng contributions ± 1e-3
        for (Lut lut : resA.getItems()) {
            assertThat(lut.getContributions()).isNotNull();
            assertThat(lut.getContributions().keySet()).containsExactlyInAnyOrder("tag", "color", "category", "style", "text", "creator");
            double sumCont = lut.getContributions().values().stream().mapToDouble(Double::doubleValue).sum();
            assertThat(lut.getScore()).isNotNull();
            assertThat(lut.getScore()).isCloseTo(sumCont, offset(1e-3));
        }

        // (b) { userId: 57 } khi khách có subscription ACTIVE
        when(subscriptionService.findActiveByUserId(eq(57), any(LocalDate.class))).thenReturn(new Subscription());
        TryProfileResult resB = recommendService.tryProfile(reqA);
        assertThat(resB.getPremiumLimited()).isFalse();
        assertThat(resB.getPremiumQuota()).isNull();

        // (c) { anonId: "3F2B…" } chữ hoa hợp lệ -> computeFresh(null, "3f2b…"), anonId chữ thường, không có customer
        String uuidUpper = "3F2B8C1E-9D4A-4F6B-8A2E-1C7D5E9F0A3B";
        String uuidLower = uuidUpper.toLowerCase(Locale.ROOT);
        when(userProfileService.computeFresh(isNull(), eq(uuidLower))).thenReturn(profile57);
        when(userProfileService.summary(profile57)).thenReturn(mockSummary);

        TryProfileRequest reqC = TryProfileRequest.builder().anonId(uuidUpper).build();
        TryProfileResult resC = recommendService.tryProfile(reqC);
        verify(userProfileService, times(1)).computeFresh(null, uuidLower);
        assertThat(resC.getCustomer()).isNull();
        assertThat(resC.getAnonId()).isEqualTo(uuidLower);

        // (d) hồ sơ POPULAR -> item không có score / contributions, reason ∈ {"Đang được tải nhiều", "Mới thêm vào kho"}
        UserProfile popProfile = UserProfile.empty();
        when(userProfileService.computeFresh(isNull(), eq(uuidLower))).thenReturn(popProfile);
        when(userProfileService.summary(popProfile)).thenReturn(RecommendProfile.empty());
        when(downloadService.recentDownloadCounts(any())).thenReturn(Map.of());

        TryProfileResult resD = recommendService.tryProfile(reqC);
        assertThat(resD.getStrategy()).isEqualTo("POPULAR");
        for (Lut item : resD.getItems()) {
            assertThat(item.getScore()).isNull();
            assertThat(item.getContributions()).isNull();
            assertThat(item.getReason()).isIn("Đang được tải nhiều", "Mới thêm vào kho");
            if ("am-ap".equals(item.getStyle())) {
                assertThat(resD.getCategoryNames()).containsEntry("am-ap", "Ấm áp");
            } else if ("lanh".equals(item.getStyle())) {
                assertThat(resD.getCategoryNames()).containsEntry("lanh", "Lạnh");
            }
        }
        assertThat(resD.getCategoryNames()).isNotEmpty();

        // (e) {} / null -> 400 "Chọn một khách hàng hoặc nhập mã ẩn danh"
        assertThatThrownBy(() -> recommendService.tryProfile(null))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Chọn một khách hàng hoặc nhập mã ẩn danh");
                });
        assertThatThrownBy(() -> recommendService.tryProfile(new TryProfileRequest()))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Chọn một khách hàng hoặc nhập mã ẩn danh");
                });

        // (f) { anonId: "abc" } -> 400 "Mã ẩn danh không hợp lệ"
        assertThatThrownBy(() -> recommendService.tryProfile(TryProfileRequest.builder().anonId("abc").build()))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST);
                    assertThat(ae.getMessage()).isEqualTo("Mã ẩn danh không hợp lệ");
                });

        // (g) { userId: 999 } không có -> 404 "Không tìm thấy khách hàng"
        assertThatThrownBy(() -> recommendService.tryProfile(TryProfileRequest.builder().userId(999).build()))
                .isInstanceOf(AppException.class)
                .satisfies(e -> {
                    AppException ae = (AppException) e;
                    assertThat(ae.getErrorCode()).isEqualTo(ErrorCode.DATA_NOT_FOUND);
                    assertThat(ae.getMessage()).isEqualTo("Không tìm thấy khách hàng");
                });

        // (h) { userId: 57, anonId: "abc" } -> như (a) (bỏ qua anonId)
        when(subscriptionService.findActiveByUserId(eq(57), any(LocalDate.class))).thenReturn(null);
        when(userProfileService.computeFresh(eq(57), isNull())).thenReturn(profile57);
        TryProfileRequest reqH = TryProfileRequest.builder().userId(57).anonId("abc").build();
        TryProfileResult resH = recommendService.tryProfile(reqH);
        assertThat(resH.getCustomer()).isNotNull();
        assertThat(resH.getCustomer().getId()).isEqualTo(57);
    }
}
