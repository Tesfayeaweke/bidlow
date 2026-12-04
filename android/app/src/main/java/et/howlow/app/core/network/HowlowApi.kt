package et.howlow.app.core.network

import et.howlow.app.BuildConfig
import et.howlow.app.core.security.IntegrityHelper
import et.howlow.app.core.storage.SessionStore
import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

interface HowlowApi {
    @POST("api/v1/auth/otp/request")
    suspend fun requestOtp(@Body body: OtpRequestBody): OtpResponseDto

    @POST("api/v1/auth/register")
    suspend fun register(@Body body: RegisterBody): AuthResponseDto

    @POST("api/v1/auth/login")
    suspend fun login(@Body body: LoginBody): AuthResponseDto

    @GET("api/v1/auth/me")
    suspend fun getProfile(): UserDto

    @GET("api/v1/auctions")
    suspend fun getAuctions(): AuctionsListResponseDto

    @GET("api/v1/auctions/{id}/audit")
    suspend fun getAuctionAudit(@Path("id") auctionId: String): AuctionAuditDto

    @POST("api/v1/bids")
    suspend fun placeBid(
        @Body body: PlaceBidBody,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Play-Integrity-Token") integrityToken: String?
    ): PlaceBidResponseDto

    @GET("api/v1/bids/mine/{auctionId}")
    suspend fun getMyBids(@Path("auctionId") auctionId: String): MyBidsResponseDto

    @GET("api/v1/wallet/balance")
    suspend fun getBalance(): WalletBalanceDto

    @GET("api/v1/wallet/transactions")
    suspend fun getTransactions(
        @Query("search") search: String = "",
        @Query("filter") filter: String = "all"
    ): TransactionsResponseDto

    @POST("api/v1/wallet/topup/initiate")
    suspend fun initiateTopup(@Body body: TopupInitiateBody): TopupInitiateResponseDto
}

object NetworkModule {
    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    fun createOkHttpClient(
        sessionStore: SessionStore,
        integrityHelper: IntegrityHelper
    ): OkHttpClient {
        val authInterceptor = Interceptor { chain ->
            val builder = chain.request().newBuilder()
                .header("X-Country-Code", "ET")
            sessionStore.getToken()?.let { token ->
                builder.header("Authorization", "Bearer $token")
            }
            integrityHelper.cachedTokenOrNull()?.let { integrity ->
                builder.header("X-Play-Integrity-Token", integrity)
            }
            chain.proceed(builder.build())
        }

        val logger = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC else HttpLoggingInterceptor.Level.NONE
        }

        return OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .addInterceptor(authInterceptor)
            .addInterceptor(logger)
            .build()
    }

    fun createApi(client: OkHttpClient): HowlowApi {
        return Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL)
            .client(client)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(HowlowApi::class.java)
    }

    fun parseErrorMessage(throwable: Throwable): String {
        if (throwable is retrofit2.HttpException) {
            val raw = throwable.response()?.errorBody()?.string()
            if (!raw.isNullOrBlank()) {
                runCatching {
                    return json.decodeFromString<ApiErrorDto>(raw).error
                }
            }
            return "Server returned HTTP ${throwable.code()}"
        }
        return throwable.localizedMessage ?: "Network unavailable. Check your connection."
    }
}
