package vn.aeoc.business.lut.feature;

import org.junit.jupiter.api.Test;
import vn.aeoc.base.constant.ErrorCode;
import vn.aeoc.base.exception.AppException;
import vn.aeoc.entity.data.mysql.lut.LutColorFeature;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

class CubeParserTest {

    private static String generateIdentityCube(int n, boolean includeDomain, double domainScale) {
        StringBuilder sb = new StringBuilder();
        sb.append("TITLE \"Identity\"\n");
        sb.append("LUT_3D_SIZE ").append(n).append("\n");
        if (includeDomain) {
            sb.append("DOMAIN_MIN 0.0 0.0 0.0\n");
            sb.append("DOMAIN_MAX ").append(domainScale).append(" ").append(domainScale).append(" ").append(domainScale).append("\n");
        }
        for (int b = 0; b < n; b++) {
            for (int g = 0; g < n; g++) {
                for (int r = 0; r < n; r++) {
                    double valR = ((double) r / (n - 1)) * domainScale;
                    double valG = ((double) g / (n - 1)) * domainScale;
                    double valB = ((double) b / (n - 1)) * domainScale;
                    sb.append(String.format(Locale.ROOT, "%.6f %.6f %.6f\n", valR, valG, valB));
                }
            }
        }
        return sb.toString();
    }

    @Test
    void tc05_fileErrors() {
        // (a) N = 17 thiếu 1 dòng
        StringBuilder sbA = new StringBuilder();
        sbA.append("LUT_3D_SIZE 17\n");
        for (int i = 0; i < 4912; i++) {
            sbA.append("0.1 0.2 0.3\n");
        }
        AppException eA = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(sbA.toString().getBytes(StandardCharsets.UTF_8))),
                AppException.class);
        assertThat(eA.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eA.getMessage()).isEqualTo("File .cube không hợp lệ: cần 4913 dòng dữ liệu, file có 4912");

        // (b) một dòng "0.1 abc 0.3" ở dòng 5 của file
        String contentB = "TITLE \"Test\"\nLUT_3D_SIZE 17\n# comment\n\n0.1 abc 0.3\n";
        AppException eB = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(contentB.getBytes(StandardCharsets.UTF_8))),
                AppException.class);
        assertThat(eB.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eB.getMessage()).isEqualTo("File .cube không hợp lệ: dòng 5 không phải 3 số thực");

        // (c) có LUT_1D_SIZE 1024
        String contentC = "TITLE \"1D\"\nLUT_1D_SIZE 1024\n0.0 0.0 0.0\n";
        AppException eC = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(contentC.getBytes(StandardCharsets.UTF_8))),
                AppException.class);
        assertThat(eC.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eC.getMessage()).isEqualTo("File .cube không hợp lệ: là LUT 1D, chỉ nhận LUT 3D");

        // (d) LUT_3D_SIZE 25
        String contentD = "LUT_3D_SIZE 25\n0.0 0.0 0.0\n";
        AppException eD = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(contentD.getBytes(StandardCharsets.UTF_8))),
                AppException.class);
        assertThat(eD.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eD.getMessage()).isEqualTo("File .cube không hợp lệ: kích thước 25 không được hỗ trợ (chỉ nhận 17, 33, 65)");

        // (e) file rỗng
        AppException eE = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(new byte[0])),
                AppException.class);
        assertThat(eE.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eE.getMessage()).isEqualTo("File .cube không hợp lệ: thiếu LUT_3D_SIZE");

        // (f) DOMAIN_MIN 1 1 1 + DOMAIN_MAX 0 0 0
        String contentF = "LUT_3D_SIZE 17\nDOMAIN_MIN 1 1 1\nDOMAIN_MAX 0 0 0\n";
        AppException eF = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(contentF.getBytes(StandardCharsets.UTF_8))),
                AppException.class);
        assertThat(eF.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eF.getMessage()).isEqualTo("File .cube không hợp lệ: DOMAIN_MIN phải nhỏ hơn DOMAIN_MAX");

        // (g) dòng "0.1 0.2"
        String contentG = "LUT_3D_SIZE 17\n0.1 0.2\n";
        AppException eG = catchThrowableOfType(
                () -> CubeParser.parse(new ByteArrayInputStream(contentG.getBytes(StandardCharsets.UTF_8))),
                AppException.class);
        assertThat(eG.getErrorCode()).isEqualTo(ErrorCode.LUT_FILE_INVALID);
        assertThat(eG.getMessage()).isEqualTo("File .cube không hợp lệ: dòng 2 không phải 3 số thực");
    }

    @Test
    void tc06_headerAndDomain() {
        // File 1: BOM, TITLE "x", # chú thích, dòng trống, LUT_3D_INPUT_RANGE 0 1
        StringBuilder sb1 = new StringBuilder();
        sb1.append("\uFEFFTITLE \"x\"\n");
        sb1.append("LUT_3D_SIZE 17\n");
        sb1.append("LUT_3D_INPUT_RANGE 0 1\n");
        sb1.append("\n");
        sb1.append("# chu thich dau tien\n");
        for (int b = 0; b < 17; b++) {
            for (int g = 0; g < 17; g++) {
                for (int r = 0; r < 17; r++) {
                    if (r == 8 && g == 8 && b == 8) {
                        sb1.append("# chu thich giua du lieu\n\n");
                    }
                    double valR = (double) r / 16.0;
                    double valG = (double) g / 16.0;
                    double valB = (double) b / 16.0;
                    sb1.append(String.format(Locale.ROOT, "%.6f %.6f %.6f\n", valR, valG, valB));
                }
            }
        }

        CubeLut lut1 = CubeParser.parse(new ByteArrayInputStream(sb1.toString().getBytes(StandardCharsets.UTF_8)));
        LutColorFeature feature1 = ColorFeatureExtractor.extract(lut1);
        assertThat(feature1.getBrightness()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getContrast()).isCloseTo(1.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getSaturation()).isCloseTo(1.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getWarmth()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getTint()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getShadowA()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getShadowB()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getHighlightA()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getHighlightB()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature1.getIsMono()).isEqualTo(0);

        // File 2: DOMAIN_MIN 0 0 0, DOMAIN_MAX 2 2 2 với dữ liệu = identity * 2
        String content2 = generateIdentityCube(17, true, 2.0);
        CubeLut lut2 = CubeParser.parse(new ByteArrayInputStream(content2.getBytes(StandardCharsets.UTF_8)));
        LutColorFeature feature2 = ColorFeatureExtractor.extract(lut2);
        assertThat(feature2.getBrightness()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getContrast()).isCloseTo(1.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getSaturation()).isCloseTo(1.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getWarmth()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getTint()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getShadowA()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getShadowB()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getHighlightA()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getHighlightB()).isCloseTo(0.0, org.assertj.core.data.Offset.offset(0.01));
        assertThat(feature2.getIsMono()).isEqualTo(0);
    }
}
