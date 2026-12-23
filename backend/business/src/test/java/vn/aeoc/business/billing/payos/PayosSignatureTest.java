package vn.aeoc.business.billing.payos;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class PayosSignatureTest {
    private static final String TEST_KEY = "downbeat-test-checksum";
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Test
    @DisplayName("TC-01: Ký tạo link khớp vector §9")
    void tc01_signCreate() {
        String cancelUrl = "http://localhost:4200/thanh-toan/ket-qua/DB2611100001";
        String returnUrl = "http://localhost:4200/thanh-toan/ket-qua/DB2611100001";
        String sig = PayosSignature.signCreate(99000, cancelUrl, "DownBeat", 2611100001L, returnUrl, TEST_KEY);
        assertThat(sig).isEqualTo("de1cc872870f3f3c6c2f56b2fca94727348d4898e3a72cdbae787970b8c7dd08");
    }

    @Test
    @DisplayName("TC-02: Ký data webhook: sắp xếp khoá, null -> rỗng khớp vector §9")
    void tc02_signDataVector() throws Exception {
        String json = """
                {
                  "orderCode": 2611100001,
                  "amount": 99000,
                  "description": "DownBeat",
                  "accountNumber": "12345678",
                  "reference": "FT2611100001",
                  "transactionDateTime": "2026-11-10 10:15:30",
                  "currency": "VND",
                  "paymentLinkId": "a1b2c3d4",
                  "code": "00",
                  "desc": "success",
                  "counterAccountBankId": "",
                  "counterAccountBankName": "",
                  "counterAccountName": null,
                  "counterAccountNumber": null,
                  "virtualAccountName": "",
                  "virtualAccountNumber": ""
                }
                """;
        JsonNode data = MAPPER.readTree(json);
        String sig = PayosSignature.signData(data, TEST_KEY);
        assertThat(sig).isEqualTo("c96085b61553e71c579afc9051bfa92e743cb042aa727ae4457a3b7cb58361f6");
    }

    @Test
    @DisplayName("TC-03: Ký data có mảng / object: khoá con sắp xếp, mảng giữ thứ tự")
    void tc03_signDataNested() throws Exception {
        String json = """
                {
                  "b": 1,
                  "extra": {
                    "b": 1,
                    "a": [2, 1]
                  }
                }
                """;
        JsonNode data = MAPPER.readTree(json);
        // Kiểm tra phần biểu diễn JSON của extra
        String extraVal = PayosSignature.signValue(data.get("extra"));
        assertThat(extraVal).isEqualTo("{\"a\":[2,1],\"b\":1}");
    }

    @Test
    @DisplayName("TC-04: verify từ chối khi sửa 1 trường, chữ ký hoa / thiếu")
    void tc04_verifyTamperAndCase() throws Exception {
        String json = """
                {
                  "orderCode": 2611100001,
                  "amount": 99000,
                  "description": "DownBeat",
                  "accountNumber": "12345678",
                  "reference": "FT2611100001",
                  "transactionDateTime": "2026-11-10 10:15:30",
                  "currency": "VND",
                  "paymentLinkId": "a1b2c3d4",
                  "code": "00",
                  "desc": "success",
                  "counterAccountBankId": "",
                  "counterAccountBankName": "",
                  "counterAccountName": null,
                  "counterAccountNumber": null,
                  "virtualAccountName": "",
                  "virtualAccountNumber": ""
                }
                """;
        JsonNode data = MAPPER.readTree(json);
        String validSig = "c96085b61553e71c579afc9051bfa92e743cb042aa727ae4457a3b7cb58361f6";

        // Ký đúng
        assertThat(PayosSignature.verify(data, validSig, TEST_KEY)).isTrue();

        // Đổi amount thành 99001
        JsonNode tamperedData = MAPPER.readTree(json.replace("99000", "99001"));
        assertThat(PayosSignature.verify(tamperedData, validSig, TEST_KEY)).isFalse();

        // Chữ ký hoa -> false
        assertThat(PayosSignature.verify(data, validSig.toUpperCase(), TEST_KEY)).isFalse();

        // Thiếu / rỗng chữ ký -> false
        assertThat(PayosSignature.verify(data, null, TEST_KEY)).isFalse();
        assertThat(PayosSignature.verify(data, "", TEST_KEY)).isFalse();
        assertThat(PayosSignature.verify(data, "   ", TEST_KEY)).isFalse();
    }
}
