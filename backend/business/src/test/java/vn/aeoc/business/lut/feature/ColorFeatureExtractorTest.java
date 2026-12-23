package vn.aeoc.business.lut.feature;

import org.junit.jupiter.api.Test;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.data.Offset.offset;

class ColorFeatureExtractorTest {

    private static CubeLut createIdentityLut(int n) {
        double[] data = new double[3 * n * n * n];
        int idx = 0;
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    data[idx++] = (double) r / (n - 1);
                    data[idx++] = (double) g / (n - 1);
                    data[idx++] = (double) b / (n - 1);
                }
            }
        }
        return new CubeLut(n, data);
    }

    @Test
    void tc01_identityAllSizes() {
        CubeLut lut17 = createIdentityLut(17);
        CubeLut lut33 = createIdentityLut(33);
        CubeLut lut65 = createIdentityLut(65);

        LutColorFeature f17 = ColorFeatureExtractor.extract(lut17);
        LutColorFeature f33 = ColorFeatureExtractor.extract(lut33);
        LutColorFeature f65 = ColorFeatureExtractor.extract(lut65);

        // Verification for f17
        assertThat(f17.getBrightness()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getContrast()).isCloseTo(1.0, offset(0.01));
        assertThat(f17.getSaturation()).isCloseTo(1.0, offset(0.01));
        assertThat(f17.getWarmth()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getTint()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getShadowA()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getShadowB()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getHighlightA()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getHighlightB()).isCloseTo(0.0, offset(0.01));
        assertThat(f17.getIsMono()).isEqualTo(0);

        // All 3 sizes give identical results (±1e-9)
        assertThat(f33.getBrightness()).isCloseTo(f17.getBrightness(), offset(1e-9));
        assertThat(f33.getContrast()).isCloseTo(f17.getContrast(), offset(1e-9));
        assertThat(f33.getSaturation()).isCloseTo(f17.getSaturation(), offset(1e-9));
        assertThat(f33.getWarmth()).isCloseTo(f17.getWarmth(), offset(1e-9));
        assertThat(f33.getTint()).isCloseTo(f17.getTint(), offset(1e-9));
        assertThat(f33.getShadowA()).isCloseTo(f17.getShadowA(), offset(1e-9));
        assertThat(f33.getShadowB()).isCloseTo(f17.getShadowB(), offset(1e-9));
        assertThat(f33.getHighlightA()).isCloseTo(f17.getHighlightA(), offset(1e-9));
        assertThat(f33.getHighlightB()).isCloseTo(f17.getHighlightB(), offset(1e-9));
        assertThat(f33.getIsMono()).isEqualTo(f17.getIsMono());

        assertThat(f65.getBrightness()).isCloseTo(f17.getBrightness(), offset(1e-9));
        assertThat(f65.getContrast()).isCloseTo(f17.getContrast(), offset(1e-9));
        assertThat(f65.getSaturation()).isCloseTo(f17.getSaturation(), offset(1e-9));
        assertThat(f65.getWarmth()).isCloseTo(f17.getWarmth(), offset(1e-9));
        assertThat(f65.getTint()).isCloseTo(f17.getTint(), offset(1e-9));
        assertThat(f65.getShadowA()).isCloseTo(f17.getShadowA(), offset(1e-9));
        assertThat(f65.getShadowB()).isCloseTo(f17.getShadowB(), offset(1e-9));
        assertThat(f65.getHighlightA()).isCloseTo(f17.getHighlightA(), offset(1e-9));
        assertThat(f65.getHighlightB()).isCloseTo(f17.getHighlightB(), offset(1e-9));
        assertThat(f65.getIsMono()).isEqualTo(f17.getIsMono());
    }

    @Test
    void tc02_grayscaleLut() {
        int n = 17;
        double[] data = new double[3 * n * n * n];
        int idx = 0;
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    double inR = (double) r / (n - 1);
                    double inG = (double) g / (n - 1);
                    double inB = (double) b / (n - 1);
                    double y = 0.2126 * inR + 0.7152 * inG + 0.0722 * inB;
                    data[idx++] = y;
                    data[idx++] = y;
                    data[idx++] = y;
                }
            }
        }

        CubeLut lut = new CubeLut(n, data);
        LutColorFeature feature = ColorFeatureExtractor.extract(lut);

        assertThat(feature.getIsMono()).isEqualTo(1);
        assertThat(feature.getSaturation()).isLessThan(0.01);
    }

    @Test
    void tc03_increaseRedDecreaseBlue() {
        int n = 33;
        double[] data = new double[3 * n * n * n];
        int idx = 0;
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    double inR = (double) r / (n - 1);
                    double inG = (double) g / (n - 1);
                    double inB = (double) b / (n - 1);

                    double outR = Math.min(inR + 0.1, 1.0);
                    double outG = inG;
                    double outB = Math.max(inB - 0.1, 0.0);

                    data[idx++] = outR;
                    data[idx++] = outG;
                    data[idx++] = outB;
                }
            }
        }

        CubeLut lut = new CubeLut(n, data);
        LutColorFeature feature = ColorFeatureExtractor.extract(lut);

        assertThat(feature.getWarmth()).isGreaterThan(3.0);
    }

    @Test
    void tc04_shadowBlueHighlightOrange() {
        int n = 33;
        double[] data = new double[3 * n * n * n];
        int idx = 0;
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    double inR = (double) r / (n - 1);
                    double inG = (double) g / (n - 1);
                    double inB = (double) b / (n - 1);

                    double m = (inR + inG + inB) / 3.0;
                    double outR = inR;
                    double outG = inG;
                    double outB = inB;

                    if (m < 0.35) {
                        outB = Math.min(1.0, outB + 0.12);
                    } else if (m > 0.65) {
                        outR = Math.min(1.0, outR + 0.08);
                        outG = Math.min(1.0, outG + 0.03);
                        outB = Math.max(0.0, outB - 0.12);
                    }

                    data[idx++] = Math.max(0.0, Math.min(1.0, outR));
                    data[idx++] = Math.max(0.0, Math.min(1.0, outG));
                    data[idx++] = Math.max(0.0, Math.min(1.0, outB));
                }
            }
        }

        CubeLut lut = new CubeLut(n, data);
        LutColorFeature feature = ColorFeatureExtractor.extract(lut);

        assertThat(feature.getShadowB()).isLessThan(0.0);
        assertThat(feature.getHighlightB()).isGreaterThan(0.0);
        assertThat(feature.getContrast()).isBetween(0.9, 1.1);
    }
}
