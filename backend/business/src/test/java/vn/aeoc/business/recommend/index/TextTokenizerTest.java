package vn.aeoc.business.recommend.index;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.business.recommend.RecommendFixtures;
import vn.aeoc.entity.data.mysql.lut.Lut;

import static org.assertj.core.api.Assertions.assertThat;

class TextTokenizerTest {

    @Test
    @DisplayName("TC-02 Tách âm tiết")
    void TC02_tokenizeText() {
        Lut a = RecommendFixtures.lutA();
        Lut b = RecommendFixtures.lutB();

        var resA = TextTokenizer.tokenize(a.getTitle(), a.getDescription());
        assertThat(resA.unigrams()).containsEntry("hoàng", 2)
                .containsEntry("hôn", 2)
                .containsEntry("ấm", 1)
                .containsEntry("tông", 1)
                .containsEntry("cam", 1);
        assertThat(resA.bigrams()).containsEntry("hoàng hôn", 2)
                .containsEntry("hôn ấm", 1)
                .containsEntry("tông cam", 1);

        assertThat(resA.allTerms())
                .doesNotContainKey("cam của")
                .doesNotContainKey("của hoàng")
                .doesNotContainKey("cam hoàng")
                .doesNotContainKey("ấm tông");

        var resB = TextTokenizer.tokenize(b.getTitle(), b.getDescription());
        assertThat(resB.unigrams()).containsEntry("hoàng", 2)
                .containsEntry("hôn", 2)
                .containsEntry("biển", 2)
                .containsEntry("lúc", 1);
        assertThat(resB.bigrams()).containsEntry("hoàng hôn", 2)
                .containsEntry("hôn biển", 1)
                .containsEntry("biển lúc", 1)
                .containsEntry("lúc hoàng", 1);

        var resRetro = TextTokenizer.tokenize("Retro 1970", "");
        assertThat(resRetro.unigrams()).containsEntry("retro", 1).containsEntry("1970", 1);
    }
}
