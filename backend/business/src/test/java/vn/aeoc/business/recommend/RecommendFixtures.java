package vn.aeoc.business.recommend;

import vn.aeoc.business.recommend.config.RecommendProperties;
import vn.aeoc.entity.data.mysql.lut.Lut;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

public class RecommendFixtures {

    public static RecommendProperties defaultProperties() {
        return new RecommendProperties();
    }

    public static List<Lut> create3Luts() {
        return List.of(lutA(), lutB(), lutC());
    }

    public static List<Lut> create30Luts() {
        return create30Luts(7);
    }

    public static List<Lut> create30Luts(long seed) {
        java.util.Random rnd = new java.util.Random(seed);
        List<Lut> luts30 = new ArrayList<>(30);
        List<String> styles = List.of("am-ap", "lanh", "co-dien", "hien-dai");
        for (int i = 1; i <= 30; i++) {
            Lut l = new Lut();
            l.setId(i);
            l.setTitle("LUT ngẫu nhiên " + i + " phong cách đẹp");
            l.setSlug("lut-ngau-nhien-" + i);
            l.setDescription("Mô tả chi tiết cho LUT " + i + " với màu sắc ấn tượng");
            l.setCreatorId(1 + rnd.nextInt(5));
            l.setStyle(styles.get(rnd.nextInt(styles.size())));
            l.setTags(List.of("tag" + rnd.nextInt(10), "tag" + (rnd.nextInt(10) + 10)));
            l.setCategories(List.of("cat" + rnd.nextInt(5)));
            l.setDownloadCount(rnd.nextInt(100));
            l.setIsPremium(i % 3 == 0 ? 1 : 0);
            l.setPublishedTime(LocalDateTime.of(2026, 1, 1, 0, 0).plusDays(i));
            l.setStatus("PUBLISHED");
            l.setColorFeature(createColor(
                    rnd.nextDouble(), rnd.nextDouble(), rnd.nextDouble(),
                    rnd.nextDouble() * 10 - 5, rnd.nextDouble(), rnd.nextDouble(),
                    rnd.nextDouble(), rnd.nextDouble(), rnd.nextDouble(), 0
            ));
            luts30.add(l);
        }
        return luts30;
    }

    public static Lut lutA() {
        Lut a = new Lut();
        a.setId(1);
        a.setSlug("hoang-hon-am");
        a.setTitle("Hoàng Hôn Ấm");
        a.setDescription("Tông cam của hoàng hôn");
        a.setCreatorId(1);
        a.setStyle("am-ap");
        a.setTags(new ArrayList<>(List.of("ấm", "hoàng hôn", "grain")));
        a.setCategories(new ArrayList<>(List.of("am-ap", "du-lich", "premiere-pro")));
        a.setDownloadCount(10);
        a.setIsPremium(1);
        a.setPublishedTime(LocalDateTime.of(2026, 1, 1, 10, 0));
        a.setStatus("PUBLISHED");
        a.setColorFeature(createColor(0.05, 1.10, 1.20, 8.0, 1.0, 0.0, 2.0, 1.0, 6.0, 0));
        return a;
    }

    public static Lut lutB() {
        Lut b = new Lut();
        b.setId(2);
        b.setSlug("hoang-hon-bien");
        b.setTitle("Hoàng Hôn Biển");
        b.setDescription("Biển lúc hoàng hôn");
        b.setCreatorId(2);
        b.setStyle("am-ap");
        b.setTags(new ArrayList<>(List.of("ấm", "biển", "hoàng hôn")));
        b.setCategories(new ArrayList<>(List.of("am-ap", "premiere-pro")));
        b.setDownloadCount(5);
        b.setIsPremium(0);
        b.setPublishedTime(LocalDateTime.of(2026, 1, 2, 10, 0));
        b.setStatus("PUBLISHED");
        b.setColorFeature(createColor(0.02, 1.05, 1.30, 6.0, 0.5, 0.5, 1.0, 1.5, 5.0, 0));
        return b;
    }

    public static Lut lutC() {
        Lut c = new Lut();
        c.setId(3);
        c.setSlug("dem-lanh");
        c.setTitle("Đêm Lạnh");
        c.setDescription("Xanh lạnh ban đêm");
        c.setCreatorId(1);
        c.setStyle("lanh");
        c.setTags(new ArrayList<>(List.of("lạnh", "xanh", "đêm")));
        c.setCategories(new ArrayList<>(List.of("lanh", "ban-dem", "capcut")));
        c.setDownloadCount(0);
        c.setIsPremium(1);
        c.setPublishedTime(LocalDateTime.of(2026, 1, 3, 10, 0));
        c.setStatus("PUBLISHED");
        c.setColorFeature(createColor(-0.03, 0.90, 0.80, -7.0, -1.0, -0.5, -4.0, -0.5, -3.0, 0));
        return c;
    }

    public static LutColorFeature createColor(double b, double c, double s, double w, double t,
                                             double sa, double sb, double ha, double hb, int mono) {
        LutColorFeature f = new LutColorFeature();
        f.setBrightness(b);
        f.setContrast(c);
        f.setSaturation(s);
        f.setWarmth(w);
        f.setTint(t);
        f.setShadowA(sa);
        f.setShadowB(sb);
        f.setHighlightA(ha);
        f.setHighlightB(hb);
        f.setIsMono(mono);
        return f;
    }
}
