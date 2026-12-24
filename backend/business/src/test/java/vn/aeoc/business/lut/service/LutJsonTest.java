package vn.aeoc.business.lut.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import vn.aeoc.entity.data.mysql.lut.Lut;
import static org.assertj.core.api.Assertions.assertThat;

class LutJsonTest {
    @Test void TC49_fileKeyIsWriteOnlyAndNullFieldsAreOmitted() throws Exception {
        Lut lut = new Lut(); lut.setFileKey("lut/a.cube");
        String json = new ObjectMapper().writeValueAsString(lut);
        assertThat(json).doesNotContain("fileKey", "beforeUrl");
        assertThat(new ObjectMapper().readValue("{\"fileKey\":\"k\"}", Lut.class).getFileKey()).isEqualTo("k");
    }
}
