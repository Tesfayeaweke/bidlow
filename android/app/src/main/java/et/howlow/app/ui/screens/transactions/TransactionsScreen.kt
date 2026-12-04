package et.howlow.app.ui.screens.transactions

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.FilterList
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import et.howlow.app.R
import et.howlow.app.core.money.MoneyFormatter
import et.howlow.app.core.network.CreditTransactionDto
import et.howlow.app.ui.MainUiState
import et.howlow.app.ui.components.PrizeImage
import et.howlow.app.ui.components.SoftCard
import et.howlow.app.ui.theme.AlertRed
import et.howlow.app.ui.theme.AlertRedText
import et.howlow.app.ui.theme.CardSurface
import et.howlow.app.ui.theme.EmeraldPrimary
import et.howlow.app.ui.theme.EmeraldText
import et.howlow.app.ui.theme.InkMuted
import et.howlow.app.ui.theme.InkPrimary
import et.howlow.app.ui.theme.InkSubtle
import et.howlow.app.ui.theme.ProductStageBg
import et.howlow.app.ui.theme.ScreenCanvas
import et.howlow.app.ui.theme.TabularNumberStyle
import et.howlow.app.ui.theme.TopUpBlueSoft
import et.howlow.app.ui.theme.TopUpBlueText
import java.math.BigDecimal

@Composable
fun TransactionsScreen(
    state: MainUiState,
    onBackToHome: () -> Unit,
    onSearchChange: (String) -> Unit,
    onCycleFilter: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenCanvas)
    ) {
        // Solid white header surface matching Stage 1 visual spec
        Surface(
            color = CardSurface,
            shadowElevation = 2.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = onBackToHome,
                        modifier = Modifier.size(34.dp)
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = "Back",
                            tint = InkPrimary
                        )
                    }
                    Text(
                        text = stringResource(R.string.transactions_title),
                        style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp),
                        color = InkPrimary
                    )
                    Spacer(modifier = Modifier.size(34.dp))
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(14.dp))
                            .background(ScreenCanvas)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Search,
                            contentDescription = null,
                            tint = InkSubtle,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Box(modifier = Modifier.weight(1f)) {
                            if (state.txSearch.isEmpty()) {
                                Text(
                                    text = stringResource(R.string.search_transactions),
                                    fontSize = 12.sp,
                                    color = InkSubtle
                                )
                            }
                            BasicTextField(
                                value = state.txSearch,
                                onValueChange = onSearchChange,
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodySmall.copy(
                                    fontSize = 12.sp,
                                    color = InkPrimary
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(ScreenCanvas)
                            .clickable(onClick = onCycleFilter),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.FilterList,
                            contentDescription = "Filter transactions",
                            tint = InkMuted,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }

        if (state.txFilter != "all") {
            Text(
                text = "Showing: ${state.txFilter}",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = EmeraldPrimary,
                modifier = Modifier.padding(start = 20.dp, top = 10.dp)
            )
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 104.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (state.transactions.isEmpty()) {
                item {
                    SoftCard(padding = 24.dp) {
                        Text(
                            text = stringResource(R.string.no_transactions),
                            style = MaterialTheme.typography.bodySmall,
                            color = InkSubtle
                        )
                    }
                }
            } else {
                items(state.transactions, key = { it.id }) { tx ->
                    TransactionRowCard(tx = tx)
                }
            }
        }
    }
}

@Composable
private fun TransactionRowCard(tx: CreditTransactionDto) {
    val isCredit = tx.amount > BigDecimal.ZERO
    val isBidFee = tx.type == "bid_fee"

    val title = if (isBidFee && tx.auctionTitle != null && tx.bidAmount != null) {
        "${tx.auctionTitle} · ${MoneyFormatter.formatEtb(tx.bidAmount)}"
    } else if (tx.type == "topup") {
        "Credit Top-Up (${tx.provider?.replaceFirstChar { it.uppercase() } ?: "Wallet"})"
    } else if (tx.type == "refund") {
        "Refund · ${tx.auctionTitle ?: "Auction"}"
    } else {
        tx.reference ?: tx.type.uppercase()
    }

    val timeLabel = tx.createdAt.take(16).replace("T", " ")

    SoftCard(padding = 14.dp) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                modifier = Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (isBidFee) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(13.dp))
                            .background(ProductStageBg)
                            .padding(3.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        PrizeImage(
                            imageUrl = tx.prizeImageUrl,
                            title = tx.auctionTitle,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(13.dp))
                            .background(TopUpBlueSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.CreditCard,
                            contentDescription = null,
                            tint = TopUpBlueText,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium.copy(fontSize = 13.sp),
                        color = InkPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (isBidFee && tx.bidStatus != null) {
                            val unique = tx.bidStatus == "UNIQUE"
                            Text(
                                text = if (unique) "Unique" else "Taken",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (unique) EmeraldText else AlertRedText
                            )
                            Text(
                                text = " · $timeLabel",
                                fontSize = 11.sp,
                                color = InkSubtle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        } else {
                            Text(
                                text = "Wallet · $timeLabel",
                                fontSize = 11.sp,
                                color = InkSubtle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.width(10.dp))
            // Strict Fintech Color Rule: top-ups/credits in Emerald (+), bid debits in Red (-)
            Text(
                text = MoneyFormatter.formatSignedEtb(tx.amount),
                style = TabularNumberStyle.copy(
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold
                ),
                color = if (isCredit) EmeraldPrimary else AlertRed
            )
        }
    }
}
