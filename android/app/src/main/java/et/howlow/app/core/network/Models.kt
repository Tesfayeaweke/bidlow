package et.howlow.app.core.network

import kotlinx.serialization.Serializable
import java.math.BigDecimal

@Serializable
data class OtpRequestBody(
    val phone: String,
    val purpose: String = "register"
)

@Serializable
data class OtpResponseDto(
    val sent: Boolean
)

@Serializable
data class RegisterBody(
    val phone: String,
    val fullName: String,
    val pin: String,
    val otpCode: String,
    val ageConfirmed18Plus: Boolean,
    val countryCode: String = "ET"
)

@Serializable
data class LoginBody(
    val phone: String,
    val pin: String
)

@Serializable
data class UserDto(
    val id: String,
    val phone: String,
    val maskedPhone: String? = null,
    val name: String,
    val role: String = "user",
    val kycLevel: Int = 1,
    @Serializable(with = BigDecimalSerializer::class)
    val balance: BigDecimal,
    val ageVerified18Plus: Boolean = true,
    val countryCode: String = "ET"
)

@Serializable
data class AuthResponseDto(
    val token: String,
    val user: UserDto
)

@Serializable
data class AuctionResultDto(
    val id: String,
    val auctionId: String,
    val winnerUserId: String? = null,
    val winnerName: String? = null,
    val winnerMaskedPhone: String? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val winningBid: BigDecimal? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val totalRevenue: BigDecimal,
    val totalBids: Int,
    val uniqueBidsCount: Int,
    val auditHash: String,
    val determinedAt: String
)

@Serializable
data class AuctionDto(
    val id: String,
    val title: String,
    val description: String,
    val category: String = "General",
    val prizeImageUrl: String,
    @Serializable(with = BigDecimalSerializer::class)
    val prizeValue: BigDecimal,
    @Serializable(with = BigDecimalSerializer::class)
    val bidFee: BigDecimal,
    @Serializable(with = BigDecimalSerializer::class)
    val minBid: BigDecimal,
    @Serializable(with = BigDecimalSerializer::class)
    val maxBid: BigDecimal,
    val status: String,
    val startsAt: String,
    val endsAt: String,
    val serverTime: String? = null,
    val timeExpired: Boolean = false,
    val totalBids: Int = 0,
    val totalParticipants: Int = 0,
    val result: AuctionResultDto? = null
)

@Serializable
data class AuctionsListResponseDto(
    val auctions: List<AuctionDto>
)

@Serializable
data class PlaceBidBody(
    val auctionId: String,
    val amount: String
)

@Serializable
data class BidItemDto(
    val id: String,
    val auctionId: String? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val amount: BigDecimal,
    @Serializable(with = BigDecimalSerializer::class)
    val feePaid: BigDecimal,
    val status: String,
    val placedAt: String
)

@Serializable
data class PlaceBidResponseDto(
    val bid: BidItemDto,
    @Serializable(with = BigDecimalSerializer::class)
    val newBalance: BigDecimal,
    val totalBids: Int,
    val totalParticipants: Int
)

@Serializable
data class MyBidsResponseDto(
    val bids: List<BidItemDto>
)

@Serializable
data class WalletBalanceDto(
    @Serializable(with = BigDecimalSerializer::class)
    val balance: BigDecimal,
    val currency: String = "ETB"
)

@Serializable
data class CreditTransactionDto(
    val id: String,
    val auctionId: String? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val amount: BigDecimal,
    @Serializable(with = BigDecimalSerializer::class)
    val balanceAfter: BigDecimal,
    val type: String,
    val status: String,
    val provider: String? = null,
    val reference: String? = null,
    val auctionTitle: String? = null,
    val prizeImageUrl: String? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val bidAmount: BigDecimal? = null,
    val bidStatus: String? = null,
    val createdAt: String
)

@Serializable
data class TransactionsResponseDto(
    val transactions: List<CreditTransactionDto>
)

@Serializable
data class TopupInitiateBody(
    val amount: String,
    val paymentMethod: String
)

@Serializable
data class TopupInitiateResponseDto(
    val txRef: String,
    val provider: String,
    val paymentMethod: String,
    @Serializable(with = BigDecimalSerializer::class)
    val amount: BigDecimal,
    val currency: String,
    val checkoutUrl: String
)

@Serializable
data class AuditDistributionItemDto(
    @Serializable(with = BigDecimalSerializer::class)
    val amount: BigDecimal,
    val count: Int
)

@Serializable
data class AuditEntryDto(
    val bidId: String,
    val maskedPhone: String,
    @Serializable(with = BigDecimalSerializer::class)
    val bidAmount: BigDecimal,
    val placedAt: String
)

@Serializable
data class AuctionAuditDto(
    val auctionId: String,
    val auctionTitle: String,
    @Serializable(with = BigDecimalSerializer::class)
    val prizeValue: BigDecimal,
    val winnerUserId: String? = null,
    val winnerName: String? = null,
    val winnerMaskedPhone: String? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val winningBid: BigDecimal? = null,
    @Serializable(with = BigDecimalSerializer::class)
    val totalRevenue: BigDecimal,
    val totalBids: Int,
    val uniqueBidsCount: Int,
    val auditHash: String,
    val determinedAt: String,
    val distribution: List<AuditDistributionItemDto> = emptyList(),
    val entries: List<AuditEntryDto> = emptyList()
)

@Serializable
data class ApiErrorDto(
    val error: String,
    val code: String? = null
)
