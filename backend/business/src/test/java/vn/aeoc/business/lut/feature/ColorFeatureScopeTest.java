package vn.aeoc.business.lut.feature;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.function.UnaryOperator;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.data.Offset.offset;

/** Phạm vi LUT hỗ trợ: đi trọn đường tệp .cube → CubeParser → ColorFeatureExtractor. */
class ColorFeatureScopeTest {

    private static final UnaryOperator<double[]> IDENTITY = c -> c;

    private static UnaryOperator<double[]> warm(double s) {
        return c -> new double[]{c[0] + s, c[1], c[2] - s};
    }

    private static UnaryOperator<double[]> saturate(double k) {
        return c -> {
            double y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            return new double[]{y + k * (c[0] - y), y + k * (c[1] - y), y + k * (c[2] - y)};
        };
    }

    private static LutColorFeature measure(int n, String header, UnaryOperator<double[]> f) {
        StringBuilder sb = new StringBuilder("LUT_3D_SIZE ").append(n).append('\n').append(header);
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    double[] o = f.apply(new double[]{r / (n - 1.0), g / (n - 1.0), b / (n - 1.0)});
                    sb.append(String.format(Locale.ROOT, "%.6f %.6f %.6f\n", o[0], o[1], o[2]));
                }
            }
        }
        return ColorFeatureExtractor.extract(
                CubeParser.parse(new ByteArrayInputStream(sb.toString().getBytes(StandardCharsets.UTF_8))));
    }

    private static double[] vec(LutColorFeature f) {
        return new double[]{f.getBrightness(), f.getContrast(), f.getSaturation(), f.getWarmth(), f.getTint(),
                f.getShadowA(), f.getShadowB(), f.getHighlightA(), f.getHighlightB(), f.getIsMono()};
    }

    @Test
    @DisplayName("Cùng phép biến đổi ở lưới 17, 33, 65 cho cùng đặc trưng")
    void sameTransformAcrossGridSizes() {
        UnaryOperator<double[]> look = c -> saturate(1.2).apply(warm(0.05).apply(
                new double[]{Math.pow(c[0], 0.9), Math.pow(c[1], 0.9), Math.pow(c[2], 0.9)}));
        double[] f17 = vec(measure(17, "", look));
        double[] f33 = vec(measure(33, "", look));
        double[] f65 = vec(measure(65, "", look));
        System.out.printf(Locale.ROOT, "LOOK 17 %s%nLOOK 33 %s%nLOOK 65 %s%n",
                java.util.Arrays.toString(f17), java.util.Arrays.toString(f33), java.util.Arrays.toString(f65));
        assertThat(f33).containsExactly(f17, offset(1e-3));
        assertThat(f65).containsExactly(f17, offset(1e-3));
    }

    @Test
    @DisplayName("Tăng độ ấm, độ bão hoà thì đặc trưng tương ứng tăng theo")
    void warmthAndSaturationAreMonotonic() {
        LutColorFeature id = measure(33, "", IDENTITY);
        LutColorFeature w1 = measure(33, "", warm(0.05));
        LutColorFeature w2 = measure(33, "", warm(0.10));
        LutColorFeature cool = measure(33, "", warm(-0.10));
        LutColorFeature s1 = measure(33, "", saturate(0.5));
        LutColorFeature s2 = measure(33, "", saturate(1.3));
        System.out.printf(Locale.ROOT, "WARM id=%.3f +0.05=%.3f +0.10=%.3f -0.10=%.3f%nSAT id=%.3f x0.5=%.3f x1.3=%.3f%n",
                id.getWarmth(), w1.getWarmth(), w2.getWarmth(), cool.getWarmth(),
                id.getSaturation(), s1.getSaturation(), s2.getSaturation());
        assertThat(cool.getWarmth()).isLessThan(id.getWarmth());
        assertThat(w1.getWarmth()).isGreaterThan(id.getWarmth());
        assertThat(w2.getWarmth()).isGreaterThan(w1.getWarmth());
        assertThat(s1.getSaturation()).isLessThan(id.getSaturation());
        assertThat(s2.getSaturation()).isGreaterThan(id.getSaturation());
    }

    @Test
    @DisplayName("Giá trị ngoài miền [0, 1] bị cắt về biên")
    void outOfRangeIsClipped() {
        double[] over = vec(measure(17, "", c -> new double[]{c[0] * 1.5 - 0.2, c[1] * 1.5 - 0.2, c[2] * 1.5 - 0.2}));
        double[] clipped = vec(measure(17, "", c -> {
            double[] o = new double[3];
            for (int i = 0; i < 3; i++) o[i] = Math.max(0, Math.min(1, c[i] * 1.5 - 0.2));
            return o;
        }));
        assertThat(over).containsExactly(clipped, offset(1e-9));
    }

    @Test
    @DisplayName("Giới hạn đã biết: miền khác [0, 1] chỉ đo đúng khi đầu ra cùng miền với đầu vào")
    void nonUnitDomainLimitation() {
        String domain = "DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n";
        LutColorFeature sameRange = measure(17, domain, c -> new double[]{c[0] * 2, c[1] * 2, c[2] * 2});
        assertThat(sameRange.getBrightness()).isCloseTo(0.0, offset(1e-3));
        LutColorFeature unitOutput = measure(17, domain, IDENTITY);
        System.out.printf(Locale.ROOT, "DOMAIN2 brightness=%.3f%n", unitOutput.getBrightness());
        assertThat(unitOutput.getBrightness()).isNegative();
    }
}
