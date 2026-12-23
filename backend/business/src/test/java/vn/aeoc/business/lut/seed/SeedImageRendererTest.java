package vn.aeoc.business.lut.seed;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

import static org.assertj.core.api.Assertions.assertThat;

class SeedImageRendererTest {

    @Test
    @DisplayName("TC-07: Ảnh sinh ra đúng kích thước")
    void tc07_imageRendererOutputDimensions() throws IOException {
        SeedImageRenderer renderer = new SeedImageRenderer();
        double[][][][] grid = CubeFilter.grid("saturate(1.5) hue-rotate(-12deg) contrast(1.15)");

        ClassPathResource res1 = new ClassPathResource("seed/kho-lut/photos/teal-sky.jpg");
        byte[] beforeBytes;
        try (InputStream in = res1.getInputStream()) {
            beforeBytes = renderer.before(in);
        }
        assertThat(beforeBytes.length).isGreaterThan(3);
        assertThat((beforeBytes[0] & 0xFF)).isEqualTo(0xFF);
        assertThat((beforeBytes[1] & 0xFF)).isEqualTo(0xD8);
        assertThat((beforeBytes[2] & 0xFF)).isEqualTo(0xFF);
        BufferedImage beforeImg = ImageIO.read(new ByteArrayInputStream(beforeBytes));
        assertThat(beforeImg.getWidth()).isEqualTo(1280);
        assertThat(beforeImg.getHeight()).isEqualTo(720);

        ClassPathResource res2 = new ClassPathResource("seed/kho-lut/photos/teal-sky.jpg");
        byte[] afterBytes;
        try (InputStream in = res2.getInputStream()) {
            afterBytes = renderer.after(in, grid);
        }
        assertThat(afterBytes.length).isGreaterThan(3);
        assertThat((afterBytes[0] & 0xFF)).isEqualTo(0xFF);
        assertThat((afterBytes[1] & 0xFF)).isEqualTo(0xD8);
        assertThat((afterBytes[2] & 0xFF)).isEqualTo(0xFF);
        BufferedImage afterImg = ImageIO.read(new ByteArrayInputStream(afterBytes));
        assertThat(afterImg.getWidth()).isEqualTo(1280);
        assertThat(afterImg.getHeight()).isEqualTo(720);

        ClassPathResource res3 = new ClassPathResource("seed/kho-lut/photos/teal-sky.jpg");
        byte[] coverBytes;
        try (InputStream in = res3.getInputStream()) {
            coverBytes = renderer.cover(in, grid, "XANH ĐIỆN ẢNH", "bold");
        }
        assertThat(coverBytes.length).isGreaterThan(3);
        assertThat((coverBytes[0] & 0xFF)).isEqualTo(0xFF);
        assertThat((coverBytes[1] & 0xFF)).isEqualTo(0xD8);
        assertThat((coverBytes[2] & 0xFF)).isEqualTo(0xFF);
        BufferedImage coverImg = ImageIO.read(new ByteArrayInputStream(coverBytes));
        assertThat(coverImg.getWidth()).isEqualTo(960);
        assertThat(coverImg.getHeight()).isEqualTo(540);
    }

    @Test
    @DisplayName("TC-08: Lưới đồng nhất không đổi ảnh")
    void tc08_identityGridDoesNotChangeImage() throws IOException {
        SeedImageRenderer renderer = new SeedImageRenderer();
        double[][][][] identityGrid = CubeFilter.grid("");

        ClassPathResource res1 = new ClassPathResource("seed/kho-lut/photos/teal-sky.jpg");
        byte[] beforeBytes;
        try (InputStream in = res1.getInputStream()) {
            beforeBytes = renderer.before(in);
        }
        BufferedImage beforeImg = ImageIO.read(new ByteArrayInputStream(beforeBytes));

        ClassPathResource res2 = new ClassPathResource("seed/kho-lut/photos/teal-sky.jpg");
        byte[] afterBytes;
        try (InputStream in = res2.getInputStream()) {
            afterBytes = renderer.after(in, identityGrid);
        }
        BufferedImage afterImg = ImageIO.read(new ByteArrayInputStream(afterBytes));

        assertThat(beforeImg.getWidth()).isEqualTo(afterImg.getWidth());
        assertThat(beforeImg.getHeight()).isEqualTo(afterImg.getHeight());

        int w = beforeImg.getWidth();
        int h = beforeImg.getHeight();
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int rgbBefore = beforeImg.getRGB(x, y);
                int rgbAfter = afterImg.getRGB(x, y);

                int rB = (rgbBefore >> 16) & 0xFF;
                int gB = (rgbBefore >> 8) & 0xFF;
                int bB = rgbBefore & 0xFF;

                int rA = (rgbAfter >> 16) & 0xFF;
                int gA = (rgbAfter >> 8) & 0xFF;
                int bA = rgbAfter & 0xFF;

                assertThat(Math.abs(rB - rA)).isLessThanOrEqualTo(3);
                assertThat(Math.abs(gB - gA)).isLessThanOrEqualTo(3);
                assertThat(Math.abs(bB - bA)).isLessThanOrEqualTo(3);
            }
        }
    }
}
