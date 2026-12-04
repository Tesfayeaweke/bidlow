package et.howlow.app.core.money

import java.math.BigDecimal
import java.math.RoundingMode
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/**
 * Exact BigDecimal currency and bid formatting helpers.
 * Never converts ETB amounts through Float or Double.
 */
object MoneyFormatter {

    private val TWO_DECIMALS = 2
    private val EXACT_DECIMAL_REGEX = Regex("""^\d{1,10}(\.\d{1,2})?$""")

    fun parseExactOrNull(raw: String): BigDecimal? {
        val trimmed = raw.trim()
        if (!EXACT_DECIMAL_REGEX.matches(trimmed)) return null
        return runCatching {
            BigDecimal(trimmed).setScale(TWO_DECIMALS, RoundingMode.UNNECESSARY)
        }.getOrNull()
    }

    fun formatEtb(amount: BigDecimal, withSuffix: Boolean = true): String {
        val scaled = amount.setScale(TWO_DECIMALS, RoundingMode.HALF_UP)
        val symbols = DecimalFormatSymbols(Locale.US)
        val df = DecimalFormat("#,##0.00", symbols)
        val numStr = df.format(scaled)
        return if (withSuffix) "$numStr ETB" else numStr
    }

    fun formatSignedEtb(amount: BigDecimal): String {
        val scaled = amount.setScale(TWO_DECIMALS, RoundingMode.HALF_UP)
        val sign = when {
            scaled.compareTo(BigDecimal.ZERO) > 0 -> "+"
            scaled.compareTo(BigDecimal.ZERO) < 0 -> "-"
            else -> ""
        }
        val absFormatted = formatEtb(scaled.abs(), withSuffix = true)
        return "$sign$absFormatted"
    }

    fun formatCompactK(amount: BigDecimal): String {
        val thousand = BigDecimal("1000")
        return if (amount >= thousand) {
            val k = amount.divide(thousand, 0, RoundingMode.HALF_UP)
            "${k.toPlainString()}k"
        } else {
            amount.setScale(0, RoundingMode.HALF_UP).toPlainString()
        }
    }

    fun formatBidCount(count: Int): String {
        return if (count == 1) "1 bid" else "$count bids"
    }

    fun validateBidInRange(
        rawAmount: String,
        minBid: BigDecimal,
        maxBid: BigDecimal
    ): Result<BigDecimal> {
        val parsed = parseExactOrNull(rawAmount)
            ?: return Result.failure(IllegalArgumentException("Enter a valid amount with up to 2 decimals (e.g. 3.17)"))
        if (parsed < minBid || parsed > maxBid) {
            return Result.failure(
                IllegalArgumentException(
                    "Bid must be between ${formatEtb(minBid, false)} and ${formatEtb(maxBid, true)}"
                )
            )
        }
        return Result.success(parsed)
    }
}
