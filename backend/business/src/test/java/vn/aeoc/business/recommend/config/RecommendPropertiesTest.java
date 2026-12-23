package vn.aeoc.business.recommend.config;

import org.assertj.core.data.Offset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RecommendPropertiesTest {

    private static final Offset<Double> EPS = Offset.offset(0.0001);

    @Test
    @DisplayName("TC-10 Chuẩn hoá trọng số")
    void TC10_normalizedWeights() {
        // Trường hợp 1: tag 0.6, năm khối kia 0.1
        RecommendProperties props = new RecommendProperties();
        props.setWeights(new RecommendProperties.Weights(0.6, 0.1, 0.1, 0.1, 0.1, 0.1));
        var w = props.normalizedWeights();

        assertThat(w.getTag()).isCloseTo(0.5455, EPS);
        assertThat(w.getColor()).isCloseTo(0.0909, EPS);
        assertThat(w.getCategory()).isCloseTo(0.0909, EPS);
        assertThat(w.getStyle()).isCloseTo(0.0909, EPS);
        assertThat(w.getText()).isCloseTo(0.0909, EPS);
        assertThat(w.getCreator()).isCloseTo(0.0909, EPS);
        assertThat(w.sum()).isCloseTo(1.0, Offset.offset(1e-9));

        // Trường hợp 2: tag = -0.1 -> IllegalStateException("recommend.weights không hợp lệ")
        RecommendProperties propsNegative = new RecommendProperties();
        propsNegative.setWeights(new RecommendProperties.Weights(-0.1, 0.25, 0.15, 0.15, 0.10, 0.05));
        assertThatThrownBy(propsNegative::normalizedWeights)
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("recommend.weights không hợp lệ");

        // Trường hợp 3: tất cả 0 -> IllegalStateException("recommend.weights không hợp lệ")
        RecommendProperties propsZero = new RecommendProperties();
        propsZero.setWeights(new RecommendProperties.Weights(0.0, 0.0, 0.0, 0.0, 0.0, 0.0));
        assertThatThrownBy(propsZero::normalizedWeights)
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("recommend.weights không hợp lệ");
    }
}
