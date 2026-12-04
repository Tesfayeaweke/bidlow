package et.howlow.app

import android.content.Context
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import et.howlow.app.ui.MainViewModel
import et.howlow.app.ui.components.FloatingBottomDock
import et.howlow.app.ui.components.MainTab
import et.howlow.app.ui.screens.auctions.AuctionsScreen
import et.howlow.app.ui.screens.auctions.BidBottomSheet
import et.howlow.app.ui.screens.auctions.ResultAuditDialog
import et.howlow.app.ui.screens.auth.AuthScreen
import et.howlow.app.ui.screens.auth.AuthViewModel
import et.howlow.app.ui.screens.home.HomeScreen
import et.howlow.app.ui.screens.profile.ProfileScreen
import et.howlow.app.ui.screens.profile.TopUpBottomSheet
import et.howlow.app.ui.screens.transactions.TransactionsScreen
import et.howlow.app.ui.theme.HowlowTheme
import java.util.Locale

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val container = (application as HowlowApplication).container

        setContent {
            val mainVm: MainViewModel = viewModel(
                factory = MainViewModel.Factory(
                    api = container.api,
                    sessionStore = container.sessionStore,
                    wsClient = container.webSocketClient,
                    integrityHelper = container.integrityHelper
                )
            )
            val uiState by mainVm.uiState.collectAsState()
            val baseContext = LocalContext.current
            val localizedContext = remember(uiState.language, baseContext) {
                createLocalizedContext(baseContext, uiState.language)
            }

            CompositionLocalProvider(LocalContext provides localizedContext) {
                HowlowTheme {
                    if (!uiState.isAuthenticated) {
                        val authVm: AuthViewModel = viewModel(
                            factory = AuthViewModel.Factory(container.api, container.sessionStore)
                        )
                        AuthScreen(
                            viewModel = authVm,
                            onAuthenticated = { token, user -> mainVm.onAuthenticated(token, user) }
                        )
                    } else {
                        MainShell(
                            mainVm = mainVm,
                            onLaunchCheckout = { url -> openCheckoutUrl(url) }
                        )
                    }
                }
            }
        }
    }

    private fun openCheckoutUrl(url: String) {
        val customTabsIntent = CustomTabsIntent.Builder().build()
        customTabsIntent.launchUrl(this, Uri.parse(url))
    }
}

@Composable
private fun MainShell(
    mainVm: MainViewModel,
    onLaunchCheckout: (String) -> Unit
) {
    val state by mainVm.uiState.collectAsState()
    val userInitial = state.user?.name?.firstOrNull()?.uppercase() ?: "H"
    val lifecycleOwner = LocalLifecycleOwner.current

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                mainVm.refreshAll()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        when (state.activeTab) {
            MainTab.HOME -> HomeScreen(
                state = state,
                onToggleHideBalance = { mainVm.toggleHideBalance() },
                onSelectFilter = { mainVm.setHomeFilter(it) },
                onViewAllAuctions = { mainVm.selectTab(MainTab.AUCTIONS) },
                onAuctionClick = { auction ->
                    if (auction.status == "active") mainVm.openBidSheet(auction)
                    else mainVm.openAuditDialog(auction.id)
                },
                onRetry = { mainVm.refreshAll() }
            )
            MainTab.TRANSACTIONS -> TransactionsScreen(
                state = state,
                onBackToHome = { mainVm.selectTab(MainTab.HOME) },
                onSearchChange = { mainVm.setTxSearch(it) },
                onCycleFilter = { mainVm.cycleTxFilter() }
            )
            MainTab.AUCTIONS -> AuctionsScreen(
                state = state,
                onOpenTopUp = { mainVm.setShowTopUpSheet(true) },
                onOpenBidSheet = { mainVm.openBidSheet(it) },
                onViewAudit = { mainVm.openAuditDialog(it) },
                onRetry = { mainVm.refreshAll() }
            )
            MainTab.PROFILE -> ProfileScreen(
                state = state,
                onOpenTopUp = { mainVm.setShowTopUpSheet(true) },
                onSelectLanguage = { mainVm.setLanguage(it) },
                onLogout = { mainVm.logout() }
            )
        }

        FloatingBottomDock(
            activeTab = state.activeTab,
            userInitial = userInitial,
            onSelectTab = { mainVm.selectTab(it) },
            modifier = Modifier.align(Alignment.BottomCenter)
        )

        state.activeBidAuction?.let { auction ->
            BidBottomSheet(
                auction = auction,
                myBids = state.myBidsByAuction[auction.id].orEmpty(),
                submitting = state.bidSubmitting,
                feedback = state.bidFeedback,
                onDismiss = { mainVm.closeBidSheet() },
                onSubmitBid = { raw -> mainVm.submitBid(raw) }
            )
        }

        state.activeAudit?.let { audit ->
            ResultAuditDialog(
                audit = audit,
                onDismiss = { mainVm.closeAuditDialog() }
            )
        }

        if (state.showTopUpSheet) {
            TopUpBottomSheet(
                error = state.topUpError,
                onDismiss = { mainVm.setShowTopUpSheet(false) },
                onSelectPayment = { amount, method ->
                    mainVm.initiateTopup(amount, method, onLaunchCheckout)
                }
            )
        }
    }
}

private fun createLocalizedContext(base: Context, langCode: String): Context {
    val locale = Locale(langCode)
    val config = Configuration(base.resources.configuration)
    config.setLocale(locale)
    return base.createConfigurationContext(config)
}
