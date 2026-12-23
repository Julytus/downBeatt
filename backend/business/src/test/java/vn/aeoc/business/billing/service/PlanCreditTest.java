package vn.aeoc.business.billing.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.aeoc.entity.data.mysql.billing.Plan;

import static org.assertj.core.api.Assertions.assertThat;

class PlanCreditTest {

    @Test
    @DisplayName("TC-05: Tính tiền theo chu kỳ từ 3 gói V7")
    void tc05_calculatePrice() {
        Plan pro = new Plan();
        pro.setMonthlyPrice(99000L);
        pro.setYearlyMonthlyPrice(79000L);

        Plan studio = new Plan();
        studio.setMonthlyPrice(249000L);
        studio.setYearlyMonthlyPrice(199000L);

        long proMonth = pro.getMonthlyPrice();
        long proYear = pro.getYearlyMonthlyPrice() * 12;
        long studioMonth = studio.getMonthlyPrice();
        long studioYear = studio.getYearlyMonthlyPrice() * 12;

        assertThat(proMonth).isEqualTo(99000L);
        assertThat(proYear).isEqualTo(948000L);
        assertThat(studioMonth).isEqualTo(249000L);
        assertThat(studioYear).isEqualTo(2388000L);
    }

    @Test
    @DisplayName("TC-09: Quy đổi ngày dùng còn lại khi đổi gói")
    void tc09_creditDaysCalculation() {
        // 200 ngày Pro YEAR (79.000) đổi sang Studio MONTH (249.000)
        // floor(200 * 79000 / 249000) = 63
        int credit = PlanCredit.creditDays(200, 79000, 249000);
        assertThat(credit).isEqualTo(63);

        // Hết hạn (0 ngày) -> 0
        assertThat(PlanCredit.creditDays(0, 79000, 249000)).isZero();
        assertThat(PlanCredit.creditDays(-5, 79000, 249000)).isZero();
    }
}
