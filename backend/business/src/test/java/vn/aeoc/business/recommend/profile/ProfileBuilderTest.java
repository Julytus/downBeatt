package vn.aeoc.business.recommend.profile;

import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.LutVectorIndex;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class ProfileBuilderTest {

    private static final Offset<Double> EPS = Offset.offset(0.0001);
    private final RecommendProperties props = RecommendFixtures.defaultProperties();

    @Test
    @DisplayName("TC-01: UT-07: hệ số suy giảm")
    void tc01_decayFactor() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // 1. VIEW 1 lần 0 ngày -> 1.0
        UserSignal s1 = new UserSignal("VIEW", 1, null, null, 1, now);
        UserProfile p1 = ProfileBuilder.build(ix, List.of(s1), List.of(), now, props);
        assertThat(p1.signals().get(0).getWeight()).isCloseTo(1.0, EPS);

        // 2. VIEW 1 lần 30 ngày -> 0.5
        UserSignal s2 = new UserSignal("VIEW", 1, null, null, 1, now.minusDays(30));
        UserProfile p2 = ProfileBuilder.build(ix, List.of(s2), List.of(), now, props);
        assertThat(p2.signals().get(0).getWeight()).isCloseTo(0.5, EPS);

        // 3. VIEW 1 lần 90 ngày -> 0.125
        UserSignal s3 = new UserSignal("VIEW", 1, null, null, 1, now.minusDays(90));
        UserProfile p3 = ProfileBuilder.build(ix, List.of(s3), List.of(), now, props);
        assertThat(p3.signals().get(0).getWeight()).isCloseTo(0.125, EPS);

        // 4. VIEW 3 lần 0 ngày -> 2.0986
        UserSignal s4 = new UserSignal("VIEW", 1, null, null, 3, now);
        UserProfile p4 = ProfileBuilder.build(ix, List.of(s4), List.of(), now, props);
        assertThat(p4.signals().get(0).getWeight()).isCloseTo(2.0986, EPS);

        // 5. DOWNLOAD 2 lần 60 ngày -> 2.1164
        UserSignal s5 = new UserSignal("DOWNLOAD", 1, null, null, 2, now.minusDays(60));
        UserProfile p5 = ProfileBuilder.build(ix, List.of(s5), List.of(), now, props);
        assertThat(p5.signals().get(0).getWeight()).isCloseTo(2.1164, EPS);

        // 6. VIEW 1 lần 90 ngày với half-life-days = 0 -> 1.0
        RecommendProperties noDecayProps = new RecommendProperties();
        noDecayProps.setHalfLifeDays(0);
        UserSignal s6 = new UserSignal("VIEW", 1, null, null, 1, now.minusDays(90));
        UserProfile p6 = ProfileBuilder.build(ix, List.of(s6), List.of(), now, noDecayProps);
        assertThat(p6.signals().get(0).getWeight()).isCloseTo(1.0, EPS);

        // 7. VIEW có lastTime sau now 2 giờ -> 1.0 (ngày âm coi là 0)
        UserSignal s7 = new UserSignal("VIEW", 1, null, null, 1, now.plusHours(2));
        UserProfile p7 = ProfileBuilder.build(ix, List.of(s7), List.of(), now, props);
        assertThat(p7.signals().get(0).getWeight()).isCloseTo(1.0, EPS);
    }

    @Test
    @DisplayName("TC-02: Hồ sơ hành vi H1")
    void tc02_behaviorProfileH1() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // H1: DOWNLOAD A (1 lần, 0 ngày, c = 5) + VIEW C (1 lần, 30 ngày, c = 0.5)
        UserSignal s1 = new UserSignal("DOWNLOAD", 1, null, null, 1, now);
        UserSignal s2 = new UserSignal("VIEW", 3, null, null, 1, now.minusDays(30));

        UserProfile profile = ProfileBuilder.build(ix, List.of(s1, s2), List.of(), now, props);

        assertThat(profile.strategy()).isEqualTo("PROFILE");
        assertThat(profile.alpha()).isEqualTo(0.0);
        assertThat(profile.positiveLutCount()).isEqualTo(2);

        ProfileVector h1 = profile.behavior();
        // tag: grain 0.6190, ấm 0.4708, hoàng hôn 0.4708, lạnh = xanh = đêm 0.0525
        assertThat(h1.tag().get("grain")).isCloseTo(0.6190, EPS);
        assertThat(h1.tag().get("ấm")).isCloseTo(0.4708, EPS);
        assertThat(h1.tag().get("hoàng hôn")).isCloseTo(0.4708, EPS);
        assertThat(h1.tag().get("lạnh")).isCloseTo(0.0525, EPS);
        assertThat(h1.tag().get("xanh")).isCloseTo(0.0525, EPS);
        assertThat(h1.tag().get("đêm")).isCloseTo(0.0525, EPS);

        // category: du-lich 0.7236, am-ap 0.5503, lanh = ban-dem 0.0643
        assertThat(h1.category().get("du-lich")).isCloseTo(0.7236, EPS);
        assertThat(h1.category().get("am-ap")).isCloseTo(0.5503, EPS);
        assertThat(h1.category().get("lanh")).isCloseTo(0.0643, EPS);
        assertThat(h1.category().get("ban-dem")).isCloseTo(0.0643, EPS);

        // style: am-ap 0.9091, lanh 0.0909
        assertThat(h1.style().get("am-ap")).isCloseTo(0.9091, EPS);
        assertThat(h1.style().get("lanh")).isCloseTo(0.0909, EPS);

        // creator: {"1": 1.0}
        assertThat(h1.creator().get("1")).isCloseTo(1.0, EPS);

        // text: "hoàng hôn" 0.4145, "đêm" 0.0553
        assertThat(h1.text().get("hoàng hôn")).isCloseTo(0.4145, EPS);
        assertThat(h1.text().get("đêm")).isCloseTo(0.0553, EPS);

        // màu = (0.8908, 0.7666, 0.2946, 0.6471, 0.7666, −0.1113, 0.6812, 0.2318, 0.6245, 0)
        double[] expectedColor = {0.8908, 0.7666, 0.2946, 0.6471, 0.7666, -0.1113, 0.6812, 0.2318, 0.6245, 0.0};
        for (int d = 0; d < 10; d++) {
            assertThat(h1.color()[d]).isCloseTo(expectedColor[d], EPS);
        }

        // mixed = behavior
        assertThat(profile.mixed().tag()).isEqualTo(h1.tag());
        assertThat(profile.mixed().color()).isEqualTo(h1.color());
    }

    @Test
    @DisplayName("TC-03: DISMISS kéo hồ sơ ra xa, không đụng khối màu")
    void tc03_dismissPullsAwayNotColor() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // H2 = H1 + DISMISS B (0 ngày, c = -4)
        UserSignal s1 = new UserSignal("DOWNLOAD", 1, null, null, 1, now);
        UserSignal s2 = new UserSignal("VIEW", 3, null, null, 1, now.minusDays(30));
        UserSignal s3 = new UserSignal("DISMISS", 2, null, null, 1, now);

        UserProfile p1 = ProfileBuilder.build(ix, List.of(s1, s2), List.of(), now, props);
        UserProfile p2 = ProfileBuilder.build(ix, List.of(s1, s2, s3), List.of(), now, props);

        assertThat(p2.positiveLutCount()).isEqualTo(2);

        ProfileVector h2 = p2.behavior();
        // tag: grain 0.3584, ấm = hoàng hôn 0.0545, lạnh 0.0304, biển −0.2867
        assertThat(h2.tag().get("grain")).isCloseTo(0.3584, EPS);
        assertThat(h2.tag().get("ấm")).isCloseTo(0.0545, EPS);
        assertThat(h2.tag().get("hoàng hôn")).isCloseTo(0.0545, EPS);
        assertThat(h2.tag().get("lạnh")).isCloseTo(0.0304, EPS);
        assertThat(h2.tag().get("biển")).isCloseTo(-0.2867, EPS);

        // category: du-lich 0.4189, am-ap −0.1024, lanh 0.0372
        assertThat(h2.category().get("du-lich")).isCloseTo(0.4189, EPS);
        assertThat(h2.category().get("am-ap")).isCloseTo(-0.1024, EPS);
        assertThat(h2.category().get("lanh")).isCloseTo(0.0372, EPS);

        // style: am-ap 0.1053, lanh 0.0526
        assertThat(h2.style().get("am-ap")).isCloseTo(0.1053, EPS);
        assertThat(h2.style().get("lanh")).isCloseTo(0.0526, EPS);

        // creator: "1" 0.5789, "2" −0.4211
        assertThat(h2.creator().get("1")).isCloseTo(0.5789, EPS);
        assertThat(h2.creator().get("2")).isCloseTo(-0.4211, EPS);

        // màu giống H1
        for (int d = 0; d < 10; d++) {
            assertThat(h2.color()[d]).isCloseTo(p1.behavior().color()[d], EPS);
        }
    }

    @Test
    @DisplayName("TC-04: SEARCH / FILTER_STYLE vào đúng khối, mẫu số theo khối")
    void tc04_searchAndFilterStyleBlockScopes() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // H3 = H1 + SEARCH "hoàng hôn" + FILTER_STYLE "lanh" + FILTER_STYLE "du-lich" + SEARCH "neon" (đều 0 ngày, c = 0.5)
        UserSignal s1 = new UserSignal("DOWNLOAD", 1, null, null, 1, now);
        UserSignal s2 = new UserSignal("VIEW", 3, null, null, 1, now.minusDays(30));
        UserSignal sSearch1 = new UserSignal("SEARCH", null, null, "hoàng hôn", 1, now);
        UserSignal sFilter1 = new UserSignal("FILTER_STYLE", null, null, "lanh", 1, now);
        UserSignal sFilter2 = new UserSignal("FILTER_STYLE", null, null, "du-lich", 1, now); // ignored: du-lich is not style of 3 Luts
        UserSignal sSearch2 = new UserSignal("SEARCH", null, null, "neon", 1, now); // ignored: no tag or text match

        UserProfile p1 = ProfileBuilder.build(ix, List.of(s1, s2), List.of(), now, props);
        UserProfile p3 = ProfileBuilder.build(ix, List.of(s1, s2, sSearch1, sFilter1, sFilter2, sSearch2), List.of(), now, props);

        assertThat(p3.signals()).hasSize(4);

        ProfileVector h3 = p3.behavior();
        // tag: grain 0.5674, hoàng hôn 0.5149, ấm 0.4315, lạnh 0.0481
        assertThat(h3.tag().get("grain")).isCloseTo(0.5674, EPS);
        assertThat(h3.tag().get("hoàng hôn")).isCloseTo(0.5149, EPS);
        assertThat(h3.tag().get("ấm")).isCloseTo(0.4315, EPS);
        assertThat(h3.tag().get("lạnh")).isCloseTo(0.0481, EPS);

        // style: am-ap 0.8333, lanh 0.1667
        assertThat(h3.style().get("am-ap")).isCloseTo(0.8333, EPS);
        assertThat(h3.style().get("lanh")).isCloseTo(0.1667, EPS);

        // text: "hoàng hôn" 0.4281
        assertThat(h3.text().get("hoàng hôn")).isCloseTo(0.4281, EPS);

        // category, creator, màu giống H1
        assertThat(h3.category()).isEqualTo(p1.behavior().category());
        assertThat(h3.creator()).isEqualTo(p1.behavior().creator());
        for (int d = 0; d < 10; d++) {
            assertThat(h3.color()[d]).isCloseTo(p1.behavior().color()[d], EPS);
        }
    }

    @Test
    @DisplayName("TC-05: Khớp từ khoá với thẻ")
    void tc05_keywordTagMatching() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // 1. "hoàng hôn" -> tag {hoàng hôn: 1}, text {hoàng, hôn, hoàng hôn: 0.5774}
        UserSignal s1 = new UserSignal("SEARCH", null, null, "hoàng hôn", 1, now);
        UserProfile p1 = ProfileBuilder.build(ix, List.of(s1), List.of(), now, props);
        assertThat(p1.behavior().tag().get("hoàng hôn")).isCloseTo(1.0, EPS);
        assertThat(p1.behavior().text().get("hoàng")).isCloseTo(0.5774, EPS);
        assertThat(p1.behavior().text().get("hôn")).isCloseTo(0.5774, EPS);
        assertThat(p1.behavior().text().get("hoàng hôn")).isCloseTo(0.5774, EPS);

        // 2. "hoàng" -> tag {hoàng hôn: 1}, text {hoàng: 1}
        UserSignal s2 = new UserSignal("SEARCH", null, null, "hoàng", 1, now);
        UserProfile p2 = ProfileBuilder.build(ix, List.of(s2), List.of(), now, props);
        assertThat(p2.behavior().tag().get("hoàng hôn")).isCloseTo(1.0, EPS);
        assertThat(p2.behavior().text().get("hoàng")).isCloseTo(1.0, EPS);

        // 3. "grain ấm" -> tag {grain: 0.7071, ấm: 0.7071}, text {ấm: 1}
        UserSignal s3 = new UserSignal("SEARCH", null, null, "grain ấm", 1, now);
        UserProfile p3 = ProfileBuilder.build(ix, List.of(s3), List.of(), now, props);
        assertThat(p3.behavior().tag().get("grain")).isCloseTo(0.7071, EPS);
        assertThat(p3.behavior().tag().get("ấm")).isCloseTo(0.7071, EPS);
        assertThat(p3.behavior().text().get("ấm")).isCloseTo(1.0, EPS);

        // 4. "neon" -> cả hai rỗng
        UserSignal s4 = new UserSignal("SEARCH", null, null, "neon", 1, now);
        UserProfile p4 = ProfileBuilder.build(ix, List.of(s4), List.of(), now, props);
        assertThat(p4.behavior().tag()).isEmpty();
        assertThat(p4.behavior().text()).isEmpty();

        // 5. Kho phụ có thẻ "đen trắng", từ khoá "b&w"
        Lut lutBW = new Lut();
        lutBW.setId(10);
        lutBW.setTitle("Đen Trắng Cổ Điển");
        lutBW.setStyle("co-dien");
        lutBW.setTags(List.of("đen trắng", "grain"));
        lutBW.setCategories(List.of("co-dien"));
        lutBW.setColorFeature(RecommendFixtures.createColor(0, 0, 0, 0, 0, 0, 0, 0, 0, 1));
        LutVectorIndex ixBW = LutVectorIndex.build(List.of(lutBW), props);

        UserSignal sBW = new UserSignal("SEARCH", null, null, "b&w", 1, now);
        UserProfile pBW = ProfileBuilder.build(ixBW, List.of(sBW), List.of(), now, props);
        assertThat(pBW.behavior().tag().get("đen trắng")).isCloseTo(1.0, EPS);
    }

    @Test
    @DisplayName("TC-06: UT-08: chỉ có khai báo")
    void tc06_declaredOnly() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        List<String> prefs = List.of("am-ap", "du-lich", "premiere-pro");
        UserProfile p = ProfileBuilder.build(ix, List.of(), prefs, now, props);

        assertThat(p.strategy()).isEqualTo("PREFERENCE");
        assertThat(p.alpha()).isEqualTo(1.0);
        assertThat(p.positiveLutCount()).isEqualTo(0);

        ProfileVector e = p.declared();
        // style {am-ap: 1}
        assertThat(e.style()).containsEntry("am-ap", 1.0);

        // category {du-lich: 0.7960, am-ap: 0.6053} (premiere-pro excluded)
        assertThat(e.category().get("du-lich")).isCloseTo(0.7960, EPS);
        assertThat(e.category().get("am-ap")).isCloseTo(0.6053, EPS);
        assertThat(e.category()).doesNotContainKey("premiere-pro");

        // tag {hoàng hôn 0.5179, ấm 0.5179, grain 0.3405, biển 0.3405}
        assertThat(e.tag().get("hoàng hôn")).isCloseTo(0.5179, EPS);
        assertThat(e.tag().get("ấm")).isCloseTo(0.5179, EPS);
        assertThat(e.tag().get("grain")).isCloseTo(0.3405, EPS);
        assertThat(e.tag().get("biển")).isCloseTo(0.3405, EPS);

        // text "hoàng hôn" 0.4445
        assertThat(e.text().get("hoàng hôn")).isCloseTo(0.4445, EPS);

        // màu = (0.6566, 0.6864, 0.6944, 0.7018, 0.6864, 0.6124, 0.6985, 0.6864, 0.7035, 0)
        double[] expectedColor = {0.6566, 0.6864, 0.6944, 0.7018, 0.6864, 0.6124, 0.6985, 0.6864, 0.7035, 0.0};
        for (int d = 0; d < 10; d++) {
            assertThat(e.color()[d]).isCloseTo(expectedColor[d], EPS);
        }

        // creator empty
        assertThat(e.creator()).isEmpty();

        // mixed = declared
        assertThat(p.mixed().style()).isEqualTo(e.style());
        assertThat(p.mixed().category()).isEqualTo(e.category());
        assertThat(p.mixed().color()).isEqualTo(e.color());
    }

    @Test
    @DisplayName("TC-07: UT-09: trộn khai báo và hành vi")
    void tc07_mixDeclaredAndBehavior() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // (a) Kho §9.1: Sở thích như TC-06 + tín hiệu H1
        List<String> prefs = List.of("am-ap", "du-lich", "premiere-pro");
        UserSignal s1 = new UserSignal("DOWNLOAD", 1, null, null, 1, now);
        UserSignal s2 = new UserSignal("VIEW", 3, null, null, 1, now.minusDays(30));

        UserProfile p = ProfileBuilder.build(ix, List.of(s1, s2), prefs, now, props);

        assertThat(p.strategy()).isEqualTo("PROFILE");
        assertThat(p.alpha()).isCloseTo(0.7143, EPS);

        ProfileVector mixed = p.mixed();
        // style: am-ap 0.9740, lanh 0.0260
        assertThat(mixed.style().get("am-ap")).isCloseTo(0.9740, EPS);
        assertThat(mixed.style().get("lanh")).isCloseTo(0.0260, EPS);

        // category: du-lich 0.7753, am-ap 0.5896, lanh = ban-dem 0.0184
        assertThat(mixed.category().get("du-lich")).isCloseTo(0.7753, EPS);
        assertThat(mixed.category().get("am-ap")).isCloseTo(0.5896, EPS);
        assertThat(mixed.category().get("lanh")).isCloseTo(0.0184, EPS);
        assertThat(mixed.category().get("ban-dem")).isCloseTo(0.0184, EPS);

        // tag: ấm = hoàng hôn 0.5044, grain 0.4200, biển 0.2432, lạnh 0.0150
        assertThat(mixed.tag().get("ấm")).isCloseTo(0.5044, EPS);
        assertThat(mixed.tag().get("hoàng hôn")).isCloseTo(0.5044, EPS);
        assertThat(mixed.tag().get("grain")).isCloseTo(0.4200, EPS);
        assertThat(mixed.tag().get("biển")).isCloseTo(0.2432, EPS);
        assertThat(mixed.tag().get("lạnh")).isCloseTo(0.0150, EPS);

        // creator {"1": 0.2857}
        assertThat(mixed.creator().get("1")).isCloseTo(0.2857, EPS);

        // màu = (0.7235, 0.7093, 0.5801, 0.6861, 0.7093, 0.4056, 0.6936, 0.5565, 0.6809, 0)
        double[] expectedColor = {0.7235, 0.7093, 0.5801, 0.6861, 0.7093, 0.4056, 0.6936, 0.5565, 0.6809, 0.0};
        for (int d = 0; d < 10; d++) {
            assertThat(mixed.color()[d]).isCloseTo(expectedColor[d], EPS);
        }

        // (b) Kho 30 LUT: sở thích 1 phong cách + VIEW 5 LUT khác nhau -> n = 5, alpha = 0.5
        List<Lut> luts30 = RecommendFixtures.create30Luts(7);
        LutVectorIndex ix30 = LutVectorIndex.build(luts30, props);
        List<UserSignal> sigs5 = List.of(
                new UserSignal("VIEW", 1, null, null, 1, now),
                new UserSignal("VIEW", 2, null, null, 1, now),
                new UserSignal("VIEW", 3, null, null, 1, now),
                new UserSignal("VIEW", 4, null, null, 1, now),
                new UserSignal("VIEW", 5, null, null, 1, now)
        );
        UserProfile p30b = ProfileBuilder.build(ix30, sigs5, List.of("am-ap"), now, props);
        assertThat(p30b.positiveLutCount()).isEqualTo(5);
        assertThat(p30b.alpha()).isCloseTo(0.5, EPS);

        // (c) Như (b) nhưng VIEW cùng 1 LUT 5 lần -> n = 1, alpha = 5/6 = 0.8333
        List<UserSignal> sigs1 = List.of(
                new UserSignal("VIEW", 1, null, null, 5, now)
        );
        UserProfile p30c = ProfileBuilder.build(ix30, sigs1, List.of("am-ap"), now, props);
        assertThat(p30c.positiveLutCount()).isEqualTo(1);
        assertThat(p30c.alpha()).isCloseTo(0.8333, EPS);
    }

    @Test
    @DisplayName("TC-08: Bảng strategy")
    void tc08_strategyTable() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // (a) Không gì -> POPULAR α 0
        UserProfile pa = ProfileBuilder.build(ix, List.of(), List.of(), now, props);
        assertThat(pa.strategy()).isEqualTo("POPULAR");
        assertThat(pa.alpha()).isEqualTo(0.0);

        // (b) Chỉ DISMISS A -> POPULAR α 0
        UserSignal sb = new UserSignal("DISMISS", 1, null, null, 1, now);
        UserProfile pb = ProfileBuilder.build(ix, List.of(sb), List.of(), now, props);
        assertThat(pb.strategy()).isEqualTo("POPULAR");
        assertThat(pb.alpha()).isEqualTo(0.0);

        // (c) Chỉ SEARCH "grain", không sở thích -> PROFILE α 0, tag = {grain: 1}
        UserSignal sc = new UserSignal("SEARCH", null, null, "grain", 1, now);
        UserProfile pc = ProfileBuilder.build(ix, List.of(sc), List.of(), now, props);
        assertThat(pc.strategy()).isEqualTo("PROFILE");
        assertThat(pc.alpha()).isEqualTo(0.0);
        assertThat(pc.mixed().tag().get("grain")).isCloseTo(1.0, EPS);

        // (d) Sở thích ["lanh"] + SEARCH "grain" -> PREFERENCE α 1
        UserProfile pd = ProfileBuilder.build(ix, List.of(sc), List.of("lanh"), now, props);
        assertThat(pd.strategy()).isEqualTo("PREFERENCE");
        assertThat(pd.alpha()).isEqualTo(1.0);

        // (e) Sở thích ["capcut", "premiere-pro"] -> POPULAR (bỏ phần mềm)
        UserProfile pe = ProfileBuilder.build(ix, List.of(), List.of("capcut", "premiere-pro"), now, props);
        assertThat(pe.strategy()).isEqualTo("POPULAR");

        // (f) Sở thích ["lanh"] + VIEW A -> PROFILE α = 5/6 = 0.8333
        UserSignal sf = new UserSignal("VIEW", 1, null, null, 1, now);
        UserProfile pf = ProfileBuilder.build(ix, List.of(sf), List.of("lanh"), now, props);
        assertThat(pf.strategy()).isEqualTo("PROFILE");
        assertThat(pf.alpha()).isCloseTo(0.8333, EPS);
    }

    @Test
    @DisplayName("TC-09: Giới hạn và lọc")
    void tc09_limitsAndFiltering() {
        LocalDateTime now = LocalDateTime.of(2026, 11, 10, 12, 0, 0);
        LutVectorIndex ix = LutVectorIndex.build(RecommendFixtures.create3Luts(), props);

        // (a) VIEW A lastTime = now - 181 ngày -> bị bỏ, POPULAR
        UserSignal sa = new UserSignal("VIEW", 1, null, null, 1, now.minusDays(181));
        UserProfile pa = ProfileBuilder.build(ix, List.of(sa), List.of(), now, props);
        assertThat(pa.strategy()).isEqualTo("POPULAR");
        assertThat(pa.signals()).isEmpty();

        // (b) 201 cặp VIEW / PREVIEW thời điểm khác nhau trên kho 30 LUT -> còn đúng 200 cặp, cũ nhất bị bỏ
        List<Lut> luts30 = RecommendFixtures.create30Luts(7);
        LutVectorIndex ix30 = LutVectorIndex.build(luts30, props);
        List<UserSignal> sigs201 = new ArrayList<>();
        for (int i = 0; i < 201; i++) {
            int lutId = (i % 30) + 1;
            String type = (i % 2 == 0) ? "VIEW" : "PREVIEW";
            sigs201.add(new UserSignal(type, lutId, null, null, 1, now.minusMinutes(i + 1)));
        }
        UserProfile pb = ProfileBuilder.build(ix30, sigs201, List.of(), now, props);
        assertThat(pb.signals()).hasSize(200);

        // (c) VIEW LUT id 99 (không có trong chỉ mục) -> bị bỏ, không tính vào n
        UserSignal sc = new UserSignal("VIEW", 99, null, null, 1, now);
        UserProfile pc = ProfileBuilder.build(ix, List.of(sc), List.of(), now, props);
        assertThat(pc.positiveLutCount()).isEqualTo(0);
        assertThat(pc.signals()).isEmpty();

        // (d) ix == null -> hồ sơ rỗng POPULAR, không lỗi
        UserProfile pd = ProfileBuilder.build(null, List.of(new UserSignal("VIEW", 1, null, null, 1, now)), List.of(), now, props);
        assertThat(pd.strategy()).isEqualTo("POPULAR");
        assertThat(pd.alpha()).isEqualTo(0.0);
    }
}
