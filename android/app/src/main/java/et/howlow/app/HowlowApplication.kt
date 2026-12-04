package et.howlow.app

import android.app.Application
import et.howlow.app.core.network.HowlowApi
import et.howlow.app.core.network.NetworkModule
import et.howlow.app.core.network.WebSocketClient
import et.howlow.app.core.security.IntegrityHelper
import et.howlow.app.core.storage.SessionStore

class AppContainer(application: Application) {
    val sessionStore = SessionStore(application)
    val integrityHelper = IntegrityHelper(application)
    private val okHttpClient = NetworkModule.createOkHttpClient(sessionStore, integrityHelper)
    val api: HowlowApi = NetworkModule.createApi(okHttpClient)
    val webSocketClient = WebSocketClient(okHttpClient)
}

class HowlowApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
