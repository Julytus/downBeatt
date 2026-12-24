package vn.aeoc.business.recommend.rank;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.business.recommend.index.ItemVector;
import vn.aeoc.business.recommend.profile.ProfileVector;
import vn.aeoc.business.recommend.profile.UserProfile;
import vn.aeoc.entity.data.mysql.recommend.UserSignal;

import java.time.LocalDateTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

class ReasonBuilderTest {

    @Test
    @DisplayName("TC-08: Câu giải thích trên ví dụ §7.7")
    void tc08_reasonsOnManualExample() {
        double invSqrt2 = 1.0 / Math.sqrt(2.0);
        double invSqrt3 = 1.0 / Math.sqrt(3.0);

        ItemVector itemA = new ItemVector(1, "am-ap", 1, false, 0, null,
                Map.of("hoàng hôn", invSqrt2, "ấm", invSqrt2), Map.of(), Map.of(), new double[]{1.2, 0.8});
        ItemVector itemB = new ItemVector(2, "am-ap", 2, false, 0, null,
                Map.of("vàng", invSqrt3, "ấm", invSqrt3, "chân dung", invSqrt3), Map.of(), Map.of(), new double[]{1.5, 1.0});
        ItemVector itemC = new ItemVector(3, "lanh", 3, false, 0, null,
                Map.of("lạnh", invSqrt3, "xanh", invSqrt3, "đêm", invSqrt3), Map.of(), Map.of(), new double[]{-1.3, -0.2});
        ItemVector itemD = new ItemVector(4, "am-ap", 4, false, 0, null,
                Map.of("ấm", invSqrt2, "lá vàng", invSqrt2), Map.of(), Map.of(), new double[]{1.0, 0.5});
        ItemVector itemE = new ItemVector(5, "teal-orange", 5, false, 0, null,
                Map.of("cam", invSqrt2, "tương phản", invSqrt2), Map.of(), Map.of(), new double[]{0.9, 0.9});

        Map<Integer, ItemVector> items = Map.of(1, itemA, 2, itemB, 3, itemC, 4, itemD, 5, itemE);
        Map<Integer, String> titles = Map.of(
                1, "Hoàng Hôn Sài Gòn",
                2, "Mật Ong",
                3, "Xanh Đêm",
                4, "Mùa Thu Hà Nội",
                5, "Cam Cháy"
        );
        Map<String, String> categoryNames = Map.of(
                "am-ap", "Ấm áp",
                "lanh", "Lạnh",
                "teal-orange", "Teal & Orange"
        );

        RecommendProperties props = new RecommendProperties();
        props.setWeights(new RecommendProperties.Weights(0.4, 0.3, 0.0, 0.3, 0.0, 0.0));
        RecommendProperties.Weights w = props.normalizedWeights();

        Map<String, Double> tagP = Map.of(
                "hoàng hôn", 0.6428,
                "ấm", 0.6428,
                "lạnh", 0.0525,
                "xanh", 0.0525,
                "đêm", 0.0525
        );
        Map<String, Double> styleP = Map.of(
                "am-ap", 0.9091,
                "lanh", 0.0909
        );
        double[] colorP = new double[]{0.9727, 0.7091};
        ProfileVector profileVectorP = new ProfileVector(tagP, Map.of(), styleP, Map.of(), Map.of(), colorP);

        List<UserSignal> signals = List.of(
                UserSignal.builder().type("DOWNLOAD").lutId(1).slug("a").count(1).days(0.0).weight(5.0).build(),
                UserSignal.builder().type("VIEW").lutId(3).slug("c").count(1).days(30.0).weight(0.5).build()
        );
        UserProfile userProfile = new UserProfile("PROFILE", 0.0, 2, ProfileVector.empty(), profileVectorP, profileVectorP, signals, List.of(), null);

        ReasonBuilder builder = new ReasonBuilder(items::get, titles::get, categoryNames, props);

        // D: tag 0.1990, style 0.2985, color 0.2967 -> b* là style (0.2985), có neo A (DOWNLOAD) -> Cùng phong cách Ấm áp với Hoàng Hôn Sài Gòn bạn đã tải
        Map<String, Double> contD = ScoreCalculator.contributions(profileVectorP, itemD, w);
        assertThat(builder.reason(userProfile, itemD, contD, "Tác giả D", 0))
                .isEqualTo("Cùng phong cách Ấm áp với Hoàng Hôn Sài Gòn bạn đã tải");

        // B: tag 0.1625, style 0.2985, color 0.2740 -> b* là style -> Cùng phong cách Ấm áp với Hoàng Hôn Sài Gòn bạn đã tải
        Map<String, Double> contB = ScoreCalculator.contributions(profileVectorP, itemB, w);
        assertThat(builder.reason(userProfile, itemB, contB, "Tác giả B", 0))
                .isEqualTo("Cùng phong cách Ấm áp với Hoàng Hôn Sài Gòn bạn đã tải");

        // E: tag 0, style 0, color 0.2969 -> b* là color -> Tông màu giống Hoàng Hôn Sài Gòn bạn đã tải
        Map<String, Double> contE = ScoreCalculator.contributions(profileVectorP, itemE, w);
        assertThat(builder.reason(userProfile, itemE, contE, "Tác giả E", 0))
                .isEqualTo("Tông màu giống Hoàng Hôn Sài Gòn bạn đã tải");

        // C: Chính LUT này có trong lịch sử VIEW -> Bạn đã xem LUT này
        Map<String, Double> contC = ScoreCalculator.contributions(profileVectorP, itemC, w);
        assertThat(builder.reason(userProfile, itemC, contC, "Tác giả C", 0))
                .isEqualTo("Bạn đã xem LUT này");
    }

    @Test
    @DisplayName("TC-09: Bảng câu giải thích §5.5")
    void tc09_reasonTableRules() {
        Map<String, String> categoryNames = Map.of(
                "phim-nhua", "Phim nhựa",
                "lanh", "Lạnh",
                "am-ap", "Ấm áp",
                "dam-cuoi", "Đám cưới",
                "ban-dem", "Ban đêm"
        );
        RecommendProperties props = new RecommendProperties();
        Map<Integer, ItemVector> itemMap = new HashMap<>();
        Map<Integer, String> titleMap = new HashMap<>();

        ReasonBuilder builder = new ReasonBuilder(itemMap::get, titleMap::get, categoryNames, props);

        // (a) PREFERENCE, E.style {phim-nhua: 1}, LUT phim-nhua -> "Vì bạn thích phong cách Phim nhựa"
        ItemVector lutA = new ItemVector(1, "phim-nhua", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        ProfileVector declaredA = new ProfileVector(Map.of(), Map.of(), Map.of("phim-nhua", 1.0), Map.of(), Map.of(), null);
        UserProfile pA = new UserProfile("PREFERENCE", 1.0, 0, declaredA, ProfileVector.empty(), declaredA, List.of(), List.of("phim-nhua"), null);
        assertThat(builder.reason(pA, lutA, null, null, 0)).isEqualTo("Vì bạn thích phong cách Phim nhựa");

        // (b) PREFERENCE, E.style {lanh: 1}, E.category {dam-cuoi: 0.8, lanh: 0.6}, LUT am-ap danh mục [dam-cuoi, am-ap] -> "Thuộc danh mục Đám cưới bạn quan tâm"
        ItemVector lutB = new ItemVector(2, "am-ap", 1, false, 0, null, Map.of(), Map.of("dam-cuoi", 0.7071, "am-ap", 0.7071), Map.of(), new double[0]);
        ProfileVector declaredB = new ProfileVector(Map.of(), Map.of("dam-cuoi", 0.8, "lanh", 0.6), Map.of("lanh", 1.0), Map.of(), Map.of(), null);
        UserProfile pB = new UserProfile("PREFERENCE", 1.0, 0, declaredB, ProfileVector.empty(), declaredB, List.of(), List.of("lanh"), null);
        assertThat(builder.reason(pB, lutB, null, null, 0)).isEqualTo("Thuộc danh mục Đám cưới bạn quan tâm");

        // (c) như (b) nhưng LUT danh mục [am-ap] -> "Hợp với sở thích màu bạn đã chọn"
        ItemVector lutC = new ItemVector(3, "am-ap", 1, false, 0, null, Map.of(), Map.of("am-ap", 1.0), Map.of(), new double[0]);
        assertThat(builder.reason(pB, lutC, null, null, 0)).isEqualTo("Hợp với sở thích màu bạn đã chọn");

        // (d) PROFILE α = 0.8333, declared.style = behavior.style = {am-ap: 1}, b* style -> "Vì bạn thích phong cách Ấm áp"
        ItemVector lutD = new ItemVector(4, "am-ap", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        ProfileVector decD = new ProfileVector(Map.of(), Map.of(), Map.of("am-ap", 1.0), Map.of(), Map.of(), null);
        ProfileVector behD = new ProfileVector(Map.of(), Map.of(), Map.of("am-ap", 1.0), Map.of(), Map.of(), null);
        UserProfile pD = new UserProfile("PROFILE", 0.8333, 1, decD, behD, decD, List.of(), List.of("am-ap"), null);
        Map<String, Double> contD = Map.of("style", 0.5);
        assertThat(builder.reason(pD, lutD, contD, null, 0)).isEqualTo("Vì bạn thích phong cách Ấm áp");

        // (e) PROFILE α = 0, behavior.style {lanh: 1} chỉ từ FILTER_STYLE, b* style -> "Vì bạn hay lọc phong cách Lạnh"
        ItemVector lutE = new ItemVector(5, "lanh", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        ProfileVector behE = new ProfileVector(Map.of(), Map.of(), Map.of("lanh", 1.0), Map.of(), Map.of(), null);
        UserProfile pE = new UserProfile("PROFILE", 0.0, 0, ProfileVector.empty(), behE, behE, List.of(), List.of(), null);
        Map<String, Double> contE = Map.of("style", 0.5);
        assertThat(builder.reason(pE, lutE, contE, null, 0)).isEqualTo("Vì bạn hay lọc phong cách Lạnh");

        // (f) b* tag, P.tag {grain: 0.6, ấm: 0.3}, x.tag {grain: 0.7071, ấm: 0.7071} -> "Có “grain” như các LUT bạn hay xem"
        ItemVector lutF = new ItemVector(6, "style-x", 1, false, 0, null, Map.of("grain", 0.7071, "ấm", 0.7071), Map.of(), Map.of(), new double[0]);
        ProfileVector mixedF = new ProfileVector(Map.of("grain", 0.6, "ấm", 0.3), Map.of(), Map.of(), Map.of(), Map.of(), null);
        UserProfile pF = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), mixedF, mixedF, List.of(), List.of(), null);
        Map<String, Double> contF = Map.of("tag", 0.5);
        assertThat(builder.reason(pF, lutF, contF, null, 0)).isEqualTo("Có “grain” như các LUT bạn hay xem");

        // (g) b* category, P.category {ban-dem: 0.5, lanh: 0.2}, x {ban-dem: 0.8, lanh: 0.6} -> "Thuộc danh mục Ban đêm bạn quan tâm"
        ItemVector lutG = new ItemVector(7, "style-x", 1, false, 0, null, Map.of(), Map.of("ban-dem", 0.8, "lanh", 0.6), Map.of(), new double[0]);
        ProfileVector mixedG = new ProfileVector(Map.of(), Map.of("ban-dem", 0.5, "lanh", 0.2), Map.of(), Map.of(), Map.of(), null);
        UserProfile pG = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), mixedG, mixedG, List.of(), List.of(), null);
        Map<String, Double> contG = Map.of("category", 0.5);
        assertThat(builder.reason(pG, lutG, contG, null, 0)).isEqualTo("Thuộc danh mục Ban đêm bạn quan tâm");

        // (h) b* creator, creatorName "Minh Color" -> "Cùng tác giả Minh Color"
        ItemVector lutH = new ItemVector(8, "style-x", 9, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        UserProfile pH = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(), List.of(), List.of(), null);
        Map<String, Double> contH = Map.of("creator", 0.5);
        assertThat(builder.reason(pH, lutH, contH, "Minh Color", 0)).isEqualTo("Cùng tác giả Minh Color");

        // (i) chỉ khối văn bản > 0, không khai báo -> "Có thể hợp gu của bạn"
        ItemVector lutI = new ItemVector(9, "style-x", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        UserProfile pI = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(), List.of(), List.of(), null);
        Map<String, Double> contI = Map.of("text", 0.5);
        assertThat(builder.reason(pI, lutI, contI, null, 0)).isEqualTo("Có thể hợp gu của bạn");

        // (j) style = color = 0.2 (hoà), có neo cùng phong cách -> câu phong cách (ưu tiên style)
        ItemVector lutJ = new ItemVector(10, "am-ap", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[]{1.0});
        ItemVector anchorJ = new ItemVector(11, "am-ap", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[]{1.0});
        itemMap.put(11, anchorJ);
        titleMap.put(11, "LUT Neo J");
        List<UserSignal> sigsJ = List.of(UserSignal.builder().type("DOWNLOAD").lutId(11).slug("neo-j").count(1).days(0.0).weight(5.0).build());
        UserProfile pJ = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(), sigsJ, List.of(), null);
        Map<String, Double> contJ = Map.of("style", 0.2, "color", 0.2);
        assertThat(builder.reason(pJ, lutJ, contJ, null, 0)).isEqualTo("Cùng phong cách Ấm áp với LUT Neo J bạn đã tải");

        // (k) neo màu có FAVORITE / PREVIEW / PURCHASE + DOWNLOAD
        ItemVector lutK = new ItemVector(12, "style-k", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[]{1.0, 1.0});
        titleMap.put(13, "Neo Fav");
        itemMap.put(13, new ItemVector(13, "diff", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[]{1.0, 1.0}));
        UserProfile pK_fav = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(),
                List.of(UserSignal.builder().type("FAVORITE").lutId(13).slug("fav").count(1).days(0.0).weight(4.0).build()), List.of(), null);
        Map<String, Double> contK = Map.of("color", 0.5);
        assertThat(builder.reason(pK_fav, lutK, contK, null, 0)).isEqualTo("Tông màu giống Neo Fav bạn đã lưu");

        titleMap.put(14, "Neo View");
        itemMap.put(14, new ItemVector(14, "diff", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[]{1.0, 1.0}));
        UserProfile pK_view = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(),
                List.of(UserSignal.builder().type("PREVIEW").lutId(14).slug("view").count(1).days(0.0).weight(2.0).build()), List.of(), null);
        assertThat(builder.reason(pK_view, lutK, contK, null, 0)).isEqualTo("Tông màu giống Neo View bạn đã xem");

        titleMap.put(15, "Neo Pur");
        itemMap.put(15, new ItemVector(15, "diff", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[]{1.0, 1.0}));
        UserProfile pK_pur = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(),
                List.of(UserSignal.builder().type("PURCHASE").lutId(15).slug("pur").count(1).days(0.0).weight(6.0).build()), List.of(), null);
        assertThat(builder.reason(pK_pur, lutK, contK, null, 0)).isEqualTo("Tông màu giống Neo Pur bạn đã chọn khi mua gói");

        // (l) chính LUT có FAVORITE / PURCHASE
        ItemVector lutL = new ItemVector(16, "style-l", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        UserProfile pL_fav = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(),
                List.of(UserSignal.builder().type("FAVORITE").lutId(16).slug("fav").count(1).days(0.0).weight(4.0).build()), List.of(), null);
        assertThat(builder.reason(pL_fav, lutL, Map.of("style", 0.5), null, 0)).isEqualTo("Có trong bộ sưu tập của bạn");

        UserProfile pL_pur = new UserProfile("PROFILE", 0.0, 1, ProfileVector.empty(), ProfileVector.empty(), ProfileVector.empty(),
                List.of(UserSignal.builder().type("PURCHASE").lutId(16).slug("pur").count(1).days(0.0).weight(6.0).build()), List.of(), null);
        assertThat(builder.reason(pL_pur, lutL, Map.of("style", 0.5), null, 0)).isEqualTo("Bạn đã chọn LUT này khi mua gói");

        // (m) POPULAR với recentDownloads 3 -> "Đang được tải nhiều"; với 0 và downloadCount 0 -> "Mới thêm vào kho"
        ItemVector lutM_pop = new ItemVector(17, "style-m", 1, false, 0, null, Map.of(), Map.of(), Map.of(), new double[0]);
        UserProfile pM_pop = UserProfile.empty();
        assertThat(builder.reason(pM_pop, lutM_pop, null, null, 3)).isEqualTo("Đang được tải nhiều");
        assertThat(builder.reason(pM_pop, lutM_pop, null, null, 0)).isEqualTo("Mới thêm vào kho");
    }
}
