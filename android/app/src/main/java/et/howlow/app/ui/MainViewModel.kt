package et.howlow.app.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import et.howlow.app.core.money.MoneyFormatter
import et.howlow.app.core.network.AuctionAuditDto
import et.howlow.app.core.network.AuctionDto
import et.howlow.app.core.network.BidItemDto
import et.howlow.app.core.network.CreditTransactionDto
import et.howlow.app.core.network.HowlowApi
import et.howlow.app.core.network.NetworkModule
import et.howlow.app.core.network.PlaceBidBody
import et.howlow.app.core.network.RealtimeEvent
import et.howlow.app.core.network.TopupInitiateBody
import et.howlow.app.core.network.UserDto
import et.howlow.app.core.network.WebSocketClient
import et.howlow.app.core.security.IntegrityHelper
import et.howlow.app.core.storage.SessionStore
import et.howlow.app.ui.components.MainTab
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.math.BigDecimal
import java.time.Instant
import java.util.UUID

data class BidFeedbackState(
    val isUnique: Boolean? = null,
    val title: String,
    val subtitle: String,
    val isError: Boolean = false
)

data class MainUiState(
    val isAuthenticated: Boolean = false,
    val user: UserDto? = null,
    val activeTab: MainTab = MainTab.HOME,
    val hideBalance: Boolean = false,
    val homeFilter: String = "All",
    val txSearch: String = "",
    val txFilter: String = "all",
    val auctions: List<AuctionDto> = emptyList(),
    val myBidsByAuction: Map<String, List<BidItemDto>> = emptyMap(),
    val transactions: List<CreditTransactionDto> = emptyList(),
    val isLoading: Boolean = false,
    val error: String? = null,
    val activeBidAuction: AuctionDto? = null,
    val bidSubmitting: Boolean = false,
    val bidFeedback: BidFeedbackState? = null,
    val activeAudit: AuctionAuditDto? = null,
    val showTopUpSheet: Boolean = false,
    val topUpError: String? = null,
    val wsConnected: Boolean = false,
    val serverClockOffsetMs: Long = 0L,
    val currentTimeMs: Long = System.currentTimeMillis(),
    val language: String = "en"
)

class MainViewModel(
    private val api: HowlowApi,
    private val sessionStore: SessionStore,
    private val wsClient: WebSocketClient,
    private val integrityHelper: IntegrityHelper
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        MainUiState(
            isAuthenticated = sessionStore.getToken() != null,
            user = sessionStore.getUser(),
            language = sessionStore.getLanguage()
        )
    )
    val uiState: StateFlow<MainUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            wsClient.connected.collect { connected ->
                _uiState.update { it.copy(wsConnected = connected) }
            }
        }
        viewModelScope.launch {
            wsClient.events.collect { event ->
                handleRealtimeEvent(event)
            }
        }
        viewModelScope.launch {
            while (true) {
                delay(1000)
                _uiState.update { it.copy(currentTimeMs = System.currentTimeMillis()) }
            }
        }
        sessionStore.getToken()?.let { token ->
            wsClient.connect(token)
            refreshAll()
        }
    }

    fun onAuthenticated(token: String, user: UserDto) {
        _uiState.update { it.copy(isAuthenticated = true, user = user, error = null) }
        wsClient.connect(token)
        refreshAll()
    }

    fun logout() {
        wsClient.disconnect()
        sessionStore.clearSession()
        _uiState.update {
            MainUiState(
                isAuthenticated = false,
                user = null,
                language = sessionStore.getLanguage()
            )
        }
    }

    fun selectTab(tab: MainTab) {
        _uiState.update { it.copy(activeTab = tab) }
        if (tab == MainTab.TRANSACTIONS) {
            refreshTransactions()
        }
    }

    fun toggleHideBalance() {
        _uiState.update { it.copy(hideBalance = !it.hideBalance) }
    }

    fun setHomeFilter(filter: String) {
        _uiState.update { it.copy(homeFilter = filter) }
    }

    fun setTxSearch(query: String) {
        _uiState.update { it.copy(txSearch = query) }
        refreshTransactions()
    }

    fun cycleTxFilter() {
        val order = listOf("all", "UNIQUE", "TAKEN", "TOPUP", "REFUND")
        val next = order[(order.indexOf(_uiState.value.txFilter) + 1) % order.size]
        _uiState.update { it.copy(txFilter = next) }
        refreshTransactions()
    }

    fun setLanguage(lang: String) {
        sessionStore.setLanguage(lang)
        _uiState.update { it.copy(language = lang) }
    }

    fun refreshAll() {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null) }
            runCatching {
                val profile = api.getProfile()
                sessionStore.updateUser(profile)
                val auctionsResp = api.getAuctions()
                val offset = auctionsResp.auctions.firstOrNull()?.serverTime?.let { srv ->
                    runCatching { Instant.parse(srv).toEpochMilli() - System.currentTimeMillis() }.getOrNull()
                } ?: 0L

                val bidsMap = mutableMapOf<String, List<BidItemDto>>()
                auctionsResp.auctions.forEach { a ->
                    runCatching { api.getMyBids(a.id).bids }.onSuccess { bidsMap[a.id] = it }
                }
                val txs = api.getTransactions(
                    search = _uiState.value.txSearch,
                    filter = _uiState.value.txFilter
                ).transactions

                wsClient.subscribeAuctions(auctionsResp.auctions.map { it.id })

                _uiState.update {
                    it.copy(
                        isLoading = false,
                        user = profile,
                        auctions = auctionsResp.auctions,
                        myBidsByAuction = bidsMap,
                        transactions = txs,
                        serverClockOffsetMs = offset
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(isLoading = false, error = NetworkModule.parseErrorMessage(err))
                }
            }
        }
    }

    fun refreshTransactions() {
        viewModelScope.launch {
            runCatching {
                api.getTransactions(
                    search = _uiState.value.txSearch,
                    filter = _uiState.value.txFilter
                ).transactions
            }.onSuccess { list ->
                _uiState.update { it.copy(transactions = list) }
            }
        }
    }

    fun openBidSheet(auction: AuctionDto) {
        _uiState.update { it.copy(activeBidAuction = auction, bidFeedback = null) }
        viewModelScope.launch {
            runCatching { api.getMyBids(auction.id).bids }.onSuccess { bids ->
                _uiState.update { state ->
                    state.copy(myBidsByAuction = state.myBidsByAuction + (auction.id to bids))
                }
            }
        }
    }

    fun closeBidSheet() {
        _uiState.update { it.copy(activeBidAuction = null, bidFeedback = null) }
    }

    fun submitBid(rawAmount: String) {
        val auction = _uiState.value.activeBidAuction ?: return
        val validation = MoneyFormatter.validateBidInRange(rawAmount, auction.minBid, auction.maxBid)
        if (validation.isFailure) {
            _uiState.update {
                it.copy(
                    bidFeedback = BidFeedbackState(
                        isUnique = null,
                        title = validation.exceptionOrNull()?.message ?: "Invalid bid amount",
                        subtitle = "",
                        isError = true
                    )
                )
            }
            return
        }

        val canonicalAmount = validation.getOrThrow().toPlainString()
        viewModelScope.launch {
            _uiState.update { it.copy(bidSubmitting = true, bidFeedback = null) }
            val integrityToken = integrityHelper.requestAttestationToken("${auction.id}:$canonicalAmount")
            runCatching {
                api.placeBid(
                    body = PlaceBidBody(auctionId = auction.id, amount = canonicalAmount),
                    idempotencyKey = UUID.randomUUID().toString(),
                    integrityToken = integrityToken
                )
            }.onSuccess { resp ->
                val isUnique = resp.bid.status == "UNIQUE"
                val updatedUser = _uiState.value.user?.copy(balance = resp.newBalance)
                if (updatedUser != null) sessionStore.updateUser(updatedUser)

                val currentBids = _uiState.value.myBidsByAuction[auction.id].orEmpty()
                val nextBids = listOf(resp.bid) + currentBids.filterNot { it.id == resp.bid.id }

                _uiState.update { state ->
                    state.copy(
                        bidSubmitting = false,
                        user = updatedUser ?: state.user,
                        myBidsByAuction = state.myBidsByAuction + (auction.id to nextBids),
                        auctions = state.auctions.map {
                            if (it.id == auction.id) it.copy(totalBids = resp.totalBids, totalParticipants = resp.totalParticipants)
                            else it
                        },
                        bidFeedback = BidFeedbackState(
                            isUnique = isUnique,
                            title = if (isUnique) "UNIQUE BID!" else "TAKEN — Duplicate!",
                            subtitle = if (isUnique) "No one else picked ${MoneyFormatter.formatEtb(resp.bid.amount)} yet."
                            else "Another player already placed ${MoneyFormatter.formatEtb(resp.bid.amount)}."
                        )
                    )
                }
                refreshTransactions()
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        bidSubmitting = false,
                        bidFeedback = BidFeedbackState(
                            isUnique = null,
                            title = NetworkModule.parseErrorMessage(err),
                            subtitle = "",
                            isError = true
                        )
                    )
                }
            }
        }
    }

    fun openAuditDialog(auctionId: String) {
        viewModelScope.launch {
            runCatching { api.getAuctionAudit(auctionId) }
                .onSuccess { audit -> _uiState.update { it.copy(activeAudit = audit) } }
                .onFailure { err -> _uiState.update { it.copy(error = NetworkModule.parseErrorMessage(err)) } }
        }
    }

    fun closeAuditDialog() {
        _uiState.update { it.copy(activeAudit = null) }
    }

    fun setShowTopUpSheet(show: Boolean) {
        _uiState.update { it.copy(showTopUpSheet = show, topUpError = null) }
    }

    fun initiateTopup(amountEtb: String, paymentMethod: String, onCheckoutUrl: (String) -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(topUpError = null) }
            runCatching {
                api.initiateTopup(TopupInitiateBody(amount = amountEtb, paymentMethod = paymentMethod))
            }.onSuccess { session ->
                _uiState.update { it.copy(showTopUpSheet = false) }
                onCheckoutUrl(session.checkoutUrl)
            }.onFailure { err ->
                _uiState.update { it.copy(topUpError = NetworkModule.parseErrorMessage(err)) }
            }
        }
    }

    private fun handleRealtimeEvent(event: RealtimeEvent) {
        when (event) {
            is RealtimeEvent.AuctionStats -> {
                _uiState.update { state ->
                    state.copy(
                        auctions = state.auctions.map {
                            if (it.id == event.auctionId) it.copy(
                                totalBids = event.totalBids,
                                totalParticipants = event.totalParticipants
                            ) else it
                        }
                    )
                }
            }
            is RealtimeEvent.BidStatusChanged -> {
                val targetAmt = MoneyFormatter.parseExactOrNull(event.amount)
                _uiState.update { state ->
                    val existing = state.myBidsByAuction[event.auctionId].orEmpty()
                    val updated = existing.map { bid ->
                        if (targetAmt != null && bid.amount.compareTo(targetAmt) == 0) {
                            bid.copy(status = event.status)
                        } else {
                            bid
                        }
                    }
                    state.copy(myBidsByAuction = state.myBidsByAuction + (event.auctionId to updated))
                }
            }
            is RealtimeEvent.WalletUpdated -> {
                val newBal = runCatching { BigDecimal(event.balance) }.getOrNull() ?: return
                _uiState.update { state ->
                    val updatedUser = state.user?.copy(balance = newBal)
                    if (updatedUser != null) sessionStore.updateUser(updatedUser)
                    state.copy(user = updatedUser ?: state.user)
                }
                refreshTransactions()
            }
            is RealtimeEvent.AuctionClosed -> {
                refreshAll()
            }
        }
    }

    class Factory(
        private val api: HowlowApi,
        private val sessionStore: SessionStore,
        private val wsClient: WebSocketClient,
        private val integrityHelper: IntegrityHelper
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return MainViewModel(api, sessionStore, wsClient, integrityHelper) as T
        }
    }
}
