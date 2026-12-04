package et.howlow.app

import et.howlow.app.core.money.MoneyFormatter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.math.BigDecimal

class MoneyFormatterTest {

    @Test
    fun parsesExactTwoDecimalsAndRejectsInvalidPrecision() {
        assertEquals(BigDecimal("3.17"), MoneyFormatter.parseExactOrNull("3.17"))
        assertEquals(BigDecimal("3.10"), MoneyFormatter.parseExactOrNull("3.1"))
        assertEquals(BigDecimal("50.00"), MoneyFormatter.parseExactOrNull("50"))
        assertNull(MoneyFormatter.parseExactOrNull("3.175"))
        assertNull(MoneyFormatter.parseExactOrNull("-1.00"))
        assertNull(MoneyFormatter.parseExactOrNull("abc"))
    }

    @Test
    fun formatsCurrencyAndSignedTransactionsWithTwoDecimals() {
        assertEquals("500.00 ETB", MoneyFormatter.formatEtb(BigDecimal("500")))
        assertEquals("+100.00 ETB", MoneyFormatter.formatSignedEtb(BigDecimal("100")))
        assertEquals("-5.00 ETB", MoneyFormatter.formatSignedEtb(BigDecimal("-5")))
    }

    @Test
    fun formatsSingularAndPluralBidCounts() {
        assertEquals("0 bids", MoneyFormatter.formatBidCount(0))
        assertEquals("1 bid", MoneyFormatter.formatBidCount(1))
        assertEquals("2 bids", MoneyFormatter.formatBidCount(2))
    }

    @Test
    fun validatesBidRangeAccurately() {
        val min = BigDecimal("0.01")
        val max = BigDecimal("50.00")
        assertTrue(MoneyFormatter.validateBidInRange("0.01", min, max).isSuccess)
        assertTrue(MoneyFormatter.validateBidInRange("50.00", min, max).isSuccess)
        assertTrue(MoneyFormatter.validateBidInRange("0.00", min, max).isFailure)
        assertTrue(MoneyFormatter.validateBidInRange("50.01", min, max).isFailure)
        assertNotNull(MoneyFormatter.validateBidInRange("1.234", min, max).exceptionOrNull())
    }
}
