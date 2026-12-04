package et.howlow.app.ui.screens.home

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import et.howlow.app.R
import et.howlow.app.core.money.MoneyFormatter
import et.howlow.app.core.network.AuctionDto
import et.howlow.app.ui.MainUiState
import et.howlow.app.ui.components.BalanceSparkline
import et.howlow.app.ui.components.CategoryDonutChart
import et.howlow.app.ui.components.PrizeImage
import et.howlow.app.ui.components.RetryBanner
import et.howlow.app.ui.components.SkeletonCard
import et.howlow.app.ui.components.SoftCard
import et.howlow.app.ui.components.categoryColor
import et.howlow.app.ui.theme.CardSurface
import et.howlow.app.ui.theme.DisplayTabularNumberStyle
import et.howlow.app.ui.theme.EmeraldPrimary
import et.howlow.app.ui.theme.InkMuted
import et.howlow.app.ui.theme.InkPrimary
import et.howlow.app.ui.theme.InkSubtle
import et.howlow.app.ui.theme.ProductStageBg
import et.howlow.app.ui.theme.ScreenCanvas
import et.howlow.app.ui.theme.TabularNumberStyle
import java.math.BigDecimal
import java.time.Instant

@Composable
fun HomeScreen(
    state: MainUiState,
    onToggleHideBalance: () -> Unit,
    onSelectFilter: (String) -> Unit,
    onViewAllAuctions: () -> Unit,
    onAuctionClick: (AuctionDto) -> Unit,
    onRetry: () -> Unit
) {
    val allBids = state.myBidsByAuction.values.flatten()
    val uniqueCount = allBids.count { it.status == "UNIQUE" }
    val balance = state.user?.balance ?: BigDecimal.ZERO

    val filteredAuctions = when (state.homeFilter) {
        "Phones" -> state.auctions.filter { it.category.equals("Phones", ignoreCase = true) }
        "Laptops" -> state.auctions.filter { it.category.equals("Laptops", ignoreCase = true) }
        "Bajaj" -> state.auctions.filter { it.category.equals("Vehicles", ignoreCase = true) }
        "Soon" -> state.auctions.sortedBy {
            runCatching { Instant.parse(it.endsAt).toEpochMilli() }.getOrDefault(Long.MAX_VALUE)
        }
        else -> state.auctions
    }

    val totalPrizePool = state.auctions.fold(BigDecimal.ZERO) { acc, a -> acc + a.prizeValue }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenCanvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        state.error?.let { err ->
            item {
                RetryBanner(message = err, onRetry = onRetry)
            }
        }

        // Card 1: Total Balance + Sparkline + Category Pills
        item {
            SoftCard(padding = 18.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = stringResource(R.string.total_balance),
                        style = MaterialTheme.typography.labelMedium,
                        color = InkMuted
                    )
                    IconButton(
                        onClick = onToggleHideBalance,
                        modifier = Modifier.size(30.dp)
                    ) {
                        Icon(
                            imageVector = if (state.hideBalance) Icons.Outlined.VisibilityOff
                            else Icons.Outlined.Visibility,
                            contentDescription = "Toggle balance",
                            tint = InkPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = if (state.hideBalance) "•••••• ETB" else MoneyFormatter.formatEtb(balance),
                    style = DisplayTabularNumberStyle.copy(
                        fontSize = 30.sp,
                        fontWeight = FontWeight.ExtraBold
                    ),
                    color = InkPrimary
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "↗ $uniqueCount unique active · ${MoneyFormatter.formatBidCount(allBids.size)}",
                    style = TabularNumberStyle.copy(
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    ),
                    color = EmeraldPrimary
                )

                Spacer(modifier = Modifier.height(10.dp))
                BalanceSparkline()
                Spacer(modifier = Modifier.height(10.dp))

                val pills = listOf(
                    "All" to stringResource(R.string.filter_all),
                    "Phones" to stringResource(R.string.filter_phones),
                    "Laptops" to stringResource(R.string.filter_laptops),
                    "Bajaj" to stringResource(R.string.filter_bajaj),
                    "Soon" to stringResource(R.string.filter_soon)
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    pills.forEach { (key, label) ->
                        val active = state.homeFilter == key
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(9.dp))
                                .background(if (active) EmeraldPrimary else Color.Transparent)
                                .clickable { onSelectFilter(key) }
                                .padding(horizontal = 11.dp, vertical = 6.dp)
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.sp,
                                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
                                color = if (active) Color.White else InkMuted
                            )
                        }
                    }
                }
            }
        }

        // Card 2: Prizes by Category Donut + Compact Auction Rows
        if (state.isLoading && state.auctions.isEmpty()) {
            item { SkeletonCard(height = 240.dp) }
        } else {
            item {
                SoftCard(padding = 16.dp) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = stringResource(R.string.prizes_by_category),
                            style = MaterialTheme.typography.titleMedium,
                            color = InkPrimary
                        )
                        Text(
                            text = stringResource(R.string.view_all),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = EmeraldPrimary,
                            modifier = Modifier.clickable(onClick = onViewAllAuctions)
                        )
                    }

                    Spacer(modifier = Modifier.height(10.dp))
                    Box(
                        modifier = Modifier.fillMaxWidth(),
                        contentAlignment = Alignment.Center
                    ) {
                        CategoryDonutChart(
                            auctions = filteredAuctions,
                            centerValueText = MoneyFormatter.formatCompactK(totalPrizePool),
                            centerSubtitle = stringResource(R.string.etb_prizes)
                        )
                    }
                    Spacer(modifier = Modifier.height(10.dp))

                    if (filteredAuctions.isEmpty()) {
                        Text(
                            text = "No auctions in this category.",
                            style = MaterialTheme.typography.bodySmall,
                            color = InkSubtle,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 12.dp)
                        )
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            filteredAuctions.forEach { auction ->
                                HomeAuctionRow(auction = auction, onClick = { onAuctionClick(auction) })
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeAuctionRow(
    auction: AuctionDto,
    onClick: () -> Unit
) {
    val active = auction.status == "active"
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(modifier = Modifier.size(46.dp)) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(13.dp))
                        .background(ProductStageBg)
                        .padding(3.dp),
                    contentAlignment = Alignment.Center
                ) {
                    PrizeImage(
                        imageUrl = auction.prizeImageUrl,
                        title = auction.title,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Box(
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .size(11.dp)
                        .clip(CircleShape)
                        .background(categoryColor(auction.category))
                        .border(2.dp, CardSurface, CircleShape)
                )
            }
            Spacer(modifier = Modifier.width(11.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = auction.title,
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 13.sp),
                    color = InkPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "${MoneyFormatter.formatEtb(auction.bidFee)} fee · ${MoneyFormatter.formatBidCount(auction.totalBids)}",
                    style = TabularNumberStyle.copy(fontSize = 11.sp),
                    color = InkSubtle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        Spacer(modifier = Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(
                text = MoneyFormatter.formatEtb(auction.prizeValue),
                style = TabularNumberStyle.copy(fontSize = 13.sp, fontWeight = FontWeight.Bold),
                color = InkPrimary
            )
            Text(
                text = if (active) "Bid →" else "Result",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (active) EmeraldPrimary else InkSubtle
            )
        }
    }
}
