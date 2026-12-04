package et.howlow.app.core.network

import et.howlow.app.BuildConfig
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

sealed interface RealtimeEvent {
    data class AuctionStats(val auctionId: String, val totalBids: Int, val totalParticipants: Int) : RealtimeEvent
    data class BidStatusChanged(val auctionId: String, val amount: String, val status: String, val message: String) : RealtimeEvent
    data class WalletUpdated(val balance: String) : RealtimeEvent
    data class AuctionClosed(val auctionId: String, val winningBid: String?) : RealtimeEvent
}

class WebSocketClient(private val okHttpClient: OkHttpClient) {
    private var socket: WebSocket? = null
    private val subscribedAuctions = mutableSetOf<String>()

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected

    private val _events = MutableSharedFlow<RealtimeEvent>(extraBufferCapacity = 64)
    val events: SharedFlow<RealtimeEvent> = _events

    fun connect(token: String) {
        disconnect()
        val url = "${BuildConfig.WS_BASE_URL}?token=$token"
        val request = Request.Builder().url(url).build()
        socket = okHttpClient.newWebSocket(
            request,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    _connected.value = true
                    subscribedAuctions.forEach { auctionId ->
                        webSocket.send("""{"action":"subscribe","auctionId":"$auctionId"}""")
                    }
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    parseAndEmit(text)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    _connected.value = false
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    _connected.value = false
                }
            }
        )
    }

    fun subscribeAuctions(auctionIds: List<String>) {
        subscribedAuctions.clear()
        subscribedAuctions.addAll(auctionIds)
        auctionIds.forEach { id ->
            socket?.send("""{"action":"subscribe","auctionId":"$id"}""")
        }
    }

    fun disconnect() {
        socket?.close(1000, "logout")
        socket = null
        _connected.value = false
    }

    private fun parseAndEmit(raw: String) {
        runCatching {
            val obj = Json.parseToJsonElement(raw).jsonObject
            when (obj["type"]?.jsonPrimitive?.content) {
                "AUCTION_STATS" -> {
                    _events.tryEmit(
                        RealtimeEvent.AuctionStats(
                            auctionId = obj["auctionId"]!!.jsonPrimitive.content,
                            totalBids = obj["totalBids"]!!.jsonPrimitive.content.toInt(),
                            totalParticipants = obj["totalParticipants"]!!.jsonPrimitive.content.toInt()
                        )
                    )
                }
                "BID_STATUS_CHANGED" -> {
                    _events.tryEmit(
                        RealtimeEvent.BidStatusChanged(
                            auctionId = obj["auctionId"]!!.jsonPrimitive.content,
                            amount = obj["amount"]!!.jsonPrimitive.content,
                            status = obj["status"]!!.jsonPrimitive.content,
                            message = obj["message"]?.jsonPrimitive?.content ?: ""
                        )
                    )
                }
                "WALLET_UPDATED" -> {
                    _events.tryEmit(
                        RealtimeEvent.WalletUpdated(
                            balance = obj["balance"]!!.jsonPrimitive.content
                        )
                    )
                }
                "AUCTION_CLOSED" -> {
                    val wb = obj["winningBid"]?.jsonPrimitive?.content
                    _events.tryEmit(
                        RealtimeEvent.AuctionClosed(
                            auctionId = obj["auctionId"]!!.jsonPrimitive.content,
                            winningBid = if (wb == "null") null else wb
                        )
                    )
                }
            }
        }
    }
}
