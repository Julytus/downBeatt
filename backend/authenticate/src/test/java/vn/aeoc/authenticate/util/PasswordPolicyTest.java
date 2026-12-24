package vn.aeoc.authenticate.util;

import org.junit.jupiter.api.Test;
import vn.aeoc.base.exception.AppException;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PasswordPolicyTest {

    @Test
    void hopLe_8Den72Byte() {
        assertThatCode(() -> PasswordPolicy.validate("12345678")).doesNotThrowAnyException();
        assertThatCode(() -> PasswordPolicy.validate("a".repeat(72))).doesNotThrowAnyException();
    }

    @Test
    void khongHopLe() {
        assertThatThrownBy(() -> PasswordPolicy.validate(null)).isInstanceOf(AppException.class);
        assertThatThrownBy(() -> PasswordPolicy.validate("1234567")).isInstanceOf(AppException.class);
        assertThatThrownBy(() -> PasswordPolicy.validate("a".repeat(73))).isInstanceOf(AppException.class);
        // 25 ký tự tiếng Việt có dấu = 75 byte UTF-8 > giới hạn 72 byte của BCrypt
        assertThatThrownBy(() -> PasswordPolicy.validate("ấ".repeat(25))).isInstanceOf(AppException.class);
    }
}
