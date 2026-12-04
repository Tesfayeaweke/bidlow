package et.howlow.app.ui.screens.auctions

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import et.howlow.app.R
import et.howlow.app.core.money.MoneyFormatter
import et.howlow.app.core.network.AuctionAuditDto
import et.howlow.app.core.network.AuctionDto
import et.howlow.app.core.network.BidItemDto
import et.howlow.app.ui.MainUiState
import et.howlow.app.ui.components.PrizeImage
import et.howlow.app.ui.components.RetryBanner
import et.howlow.app.ui.components.SkeletonCard
import et.howlow.app.ui.components.SoftCard
import et.howlow.app.ui.theme.AlertRedSoft
import et.howlow.app.ui.theme.AlertRedText
import et.howlow.app.ui.theme.CardSurface
import et.howlow.app.ui.theme.EmeraldPrimary
import et.howlow.app.ui.theme.EmeraldSoft
import et.howlow.app.ui.theme.EmeraldText
import et.howlow.app.ui.theme.InkMuted
import et.howlow.app.ui.theme.InkPrimary
import et.howlow.app.ui.theme.InkSubtle
import et.howlow.app.ui.theme.ProductStageBg
import et.howlow.app.ui.theme.ScreenCanvas
import et.howlow.app.ui.theme.TabularNumberStyle
import java.time.Instant

@Composable
fun AuctionsScreen(
    state: MainUiState,
    onOpenTopUp: () -> Unit,
    onOpenBidSheet: (AuctionDto) -> Unit,
    onViewAudit: (String) -> Unit,
    onRetry: () -> Unit
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenCanvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.live_auctions),
                        style = MaterialTheme.typography.titleLarge,
                        color = InkPrimary
                    )
                    Text(
                        text = stringResource(R.string.live_auctions_sub),
                        style = MaterialTheme.typography.bodySmall,
                        color = InkMuted
                    )
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(11.dp))
                        .background(EmeraldSoft)
                        .clickable(onClick = onOpenTopUp)
                        .padding(horizontal = 12.dp, vertical = 7.dp)
                ) {
                    Text(
                        text = stringResource(R.string.top_up_short),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = EmeraldText
                    )
                }
            }
        }

        state.error?.let { err ->
            item { RetryBanner(message = err, onRetry = onRetry) }
        }

        if (state.isLoading && state.auctions.isEmpty()) {
            items(2) { SkeletonCard(height = 280.dp) }
        } else {
            items(state.auctions, key = { it.id }) { auction ->
                AuctionCard(
                    auction = auction,
                    syncedNowMs = state.currentTimeMs + state.serverClockOffsetMs,
                    onPlaceBid = { onOpenBidSheet(auction) },
                    onViewAudit = { onViewAudit(auction.id) }
                )
            }
        }
    }
}

@Composable
private fun AuctionCard(
    auction: AuctionDto,
    syncedNowMs: Long,
    onPlaceBid: () -> Unit,
    onViewAudit: () -> Unit
) {
    val active = auction.status == "active"
    val timeBadge = remember(auction.endsAt, syncedNowMs, active) {
        if (!active) return@remember null
        val endMs = runCatching { Instant.parse(auction.endsAt).toEpochMilli() }.getOrDefault(syncedNowMs)
        val remainingSec = ((endMs - syncedNowMs) / 1000L).coerceAtLeast(0L)
        val mins = remainingSec / 60L
        val secs = remainingSec % 60L
        if (mins >= 60L) {
            "${mins / 60L}h ${mins % 60L}m"
        } else {
            "%02dm %02ds".format(mins, secs)
        }
    }

    SoftCard(padding = 14.dp) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(148.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(ProductStageBg)
                .padding(10.dp)
        ) {
            PrizeImage(
                imageUrl = auction.prizeImageUrl,
                title = auction.title,
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxSize()
            )
            Surface(
                shape = RoundedCornerShape(99.dp),
                color = if (active) EmeraldSoft.copy(alpha = 0.96f) else Color(0xFFF3F4F6),
                shadowElevation = 2.dp,
                modifier = Modifier.align(Alignment.TopEnd)
            ) {
                Text(
                    text = timeBadge ?: stringResource(R.string.closed_badge),
                    style = TabularNumberStyle.copy(fontSize = 10.sp, fontWeight = FontWeight.Bold),
                    color = if (active) EmeraldText else InkMuted,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = auction.title,
            style = MaterialTheme.typography.titleMedium,
            color = InkPrimary
        )
        Text(
            text = auction.description,
            style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp),
            color = InkMuted
        )

        Spacer(modifier = Modifier.height(12.dp))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(ScreenCanvas)
                .padding(10.dp),
            horizontalArrangement = Arrangement.SpaceEvenly
        ) {
            StatCell(
                label = stringResource(R.string.worth_label),
                value = MoneyFormatter.formatEtb(auction.prizeValue, false),
                valueColor = InkPrimary,
                modifier = Modifier.weight(1f)
            )
            StatCell(
                label = stringResource(R.string.ticket_fee_label),
                value = MoneyFormatter.formatEtb(auction.bidFee),
                valueColor = EmeraldPrimary,
                modifier = Modifier.weight(1f)
            )
            StatCell(
                label = stringResource(R.string.total_bids_label),
                value = MoneyFormatter.formatBidCount(auction.totalBids),
                valueColor = InkPrimary,
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(modifier = Modifier.height(12.dp))
        if (active) {
            Button(
                onClick = onPlaceBid,
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = EmeraldPrimary,
                    contentColor = Color.White
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(44.dp)
            ) {
                Text(
                    text = stringResource(R.string.place_secret_bid),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        } else {
            Button(
                onClick = onViewAudit,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = EmeraldSoft,
                    contentColor = EmeraldText
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(44.dp)
            ) {
                Text(
                    text = stringResource(R.string.view_winner_audit),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}

@Composable
private fun StatCell(
    label: String,
    value: String,
    valueColor: Color,
    modifier: Modifier = Modifier
) {
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(text = label, fontSize = 10.sp, color = InkSubtle)
        Text(
            text = value,
            style = TabularNumberStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
            color = valueColor
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BidBottomSheet(
    auction: AuctionDto,
    myBids: List<BidItemDto>,
    submitting: Boolean,
    feedback: et.howlow.app.ui.BidFeedbackState?,
    onDismiss: () -> Unit,
    onSubmitBid: (String) -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var bidInput by remember { mutableStateOf("") }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = CardSurface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(15.dp))
                            .background(ProductStageBg)
                            .padding(4.dp)
                    ) {
                        PrizeImage(
                            imageUrl = auction.prizeImageUrl,
                            title = auction.title,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = auction.title,
                            style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp),
                            color = InkPrimary
                        )
                        Text(
                            text = "Worth ${MoneyFormatter.formatEtb(auction.prizeValue)} · Fee ${MoneyFormatter.formatEtb(auction.bidFee)}",
                            style = TabularNumberStyle.copy(fontSize = 12.sp),
                            color = InkMuted
                        )
                    }
                }
                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(Color(0xFFF3F4F6))
                ) {
                    Icon(Icons.Outlined.Close, contentDescription = "Close", modifier = Modifier.size(16.dp))
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(ScreenCanvas)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = stringResource(R.string.allowed_bid_range),
                    fontSize = 12.sp,
                    color = InkMuted
                )
                Text(
                    text = "${MoneyFormatter.formatEtb(auction.minBid, false)} — ${MoneyFormatter.formatEtb(auction.maxBid)}",
                    style = TabularNumberStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
                    color = InkPrimary
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = stringResource(R.string.enter_secret_bid),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = InkMuted
                )
                OutlinedTextField(
                    value = bidInput,
                    onValueChange = { bidInput = it },
                    singleLine = true,
                    placeholder = {
                        Text(
                            text = "e.g. 3.17",
                            modifier = Modifier.fillMaxWidth(),
                            textAlign = TextAlign.Center,
                            color = InkSubtle
                        )
                    },
                    textStyle = TabularNumberStyle.copy(
                        fontSize = 22.sp,
                        fontWeight = FontWeight.ExtraBold,
                        textAlign = TextAlign.Center,
                        color = InkPrimary
                    ),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    shape = RoundedCornerShape(13.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Color.White,
                        unfocusedContainerColor = ScreenCanvas,
                        focusedBorderColor = EmeraldPrimary.copy(alpha = 0.6f),
                        unfocusedBorderColor = Color.Transparent
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }

            feedback?.let { fb ->
                val positive = fb.isUnique == true && !fb.isError
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = if (positive) EmeraldSoft else AlertRedSoft,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = fb.title,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = if (positive) EmeraldText else AlertRedText,
                            textAlign = TextAlign.Center
                        )
                        if (fb.subtitle.isNotBlank()) {
                            Text(
                                text = fb.subtitle,
                                fontSize = 11.sp,
                                color = if (positive) EmeraldText else AlertRedText,
                                textAlign = TextAlign.Center
                            )
                        }
                    }
                }
            }

            Button(
                onClick = { onSubmitBid(bidInput) },
                enabled = !submitting && bidInput.isNotBlank(),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = EmeraldPrimary,
                    contentColor = Color.White
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
            ) {
                if (submitting) {
                    CircularProgressIndicator(
                        color = Color.White,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(18.dp)
                    )
                } else {
                    Text(
                        text = stringResource(R.string.submit_secret_bid),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = stringResource(R.string.your_bids_on_item),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = InkMuted
                )
                if (myBids.isEmpty()) {
                    Text(
                        text = "No bids placed yet on this item.",
                        fontSize = 11.sp,
                        color = InkSubtle
                    )
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 140.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        myBids.forEach { bid ->
                            val isUnique = bid.status == "UNIQUE"
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(11.dp))
                                    .background(if (isUnique) EmeraldSoft else AlertRedSoft)
                                    .padding(horizontal = 12.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = MoneyFormatter.formatEtb(bid.amount),
                                    style = TabularNumberStyle.copy(
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold
                                    ),
                                    color = if (isUnique) EmeraldText else AlertRedText
                                )
                                Text(
                                    text = if (isUnique) stringResource(R.string.unique_badge)
                                    else stringResource(R.string.taken_badge),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isUnique) EmeraldText else AlertRedText
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ResultAuditDialog(
    audit: AuctionAuditDto,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val hasWinner = audit.winningBid != null && audit.winnerMaskedPhone != null

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = CardSurface,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .padding(20.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = stringResource(R.string.provably_fair_result),
                        style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp),
                        color = InkPrimary
                    )
                    IconButton(
                        onClick = onDismiss,
                        modifier = Modifier
                            .size(30.dp)
                            .clip(CircleShape)
                            .background(Color(0xFFF3F4F6))
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = "Close", modifier = Modifier.size(16.dp))
                    }
                }

                Surface(
                    shape = RoundedCornerShape(18.dp),
                    color = if (hasWinner) EmeraldSoft else Color(0xFFF3F4F6),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = if (hasWinner) {
                            "${audit.winnerName ?: "Winner"} (${audit.winnerMaskedPhone}) won ${audit.auctionTitle} with ${MoneyFormatter.formatEtb(audit.winningBid!!)}"
                        } else {
                            "No unique bids! All amounts were duplicated. No winner."
                        },
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (hasWinner) EmeraldText else InkPrimary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(16.dp)
                    )
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(ScreenCanvas)
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly
                ) {
                    StatCell("Bids", "${audit.totalBids}", InkPrimary, Modifier.weight(1f))
                    StatCell("Unique", "${audit.uniqueBidsCount}", EmeraldPrimary, Modifier.weight(1f))
                    StatCell("Revenue", MoneyFormatter.formatEtb(audit.totalRevenue, false), InkPrimary, Modifier.weight(1f))
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(ScreenCanvas)
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = stringResource(R.string.audit_hash_label),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = InkMuted
                        )
                        Icon(
                            imageVector = Icons.Outlined.ContentCopy,
                            contentDescription = "Copy hash",
                            tint = EmeraldPrimary,
                            modifier = Modifier
                                .size(15.dp)
                                .clickable {
                                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("HOWLOW Audit Hash", audit.auditHash))
                                }
                        )
                    }
                    Text(
                        text = audit.auditHash,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = InkPrimary
                    )
                }

                Text(
                    text = stringResource(R.string.bid_distribution_label),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = InkMuted
                )

                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    audit.distribution.take(30).forEach { item ->
                        val isWinnerRow = audit.winningBid != null && item.amount.compareTo(audit.winningBid) == 0
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isWinnerRow) EmeraldSoft else ScreenCanvas)
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = MoneyFormatter.formatEtb(item.amount),
                                style = TabularNumberStyle.copy(
                                    fontSize = 12.sp,
                                    fontWeight = if (isWinnerRow) FontWeight.Bold else FontWeight.Medium
                                ),
                                color = if (isWinnerRow) EmeraldText else InkPrimary
                            )
                            Text(
                                text = "×${item.count} " + when {
                                    isWinnerRow -> "Winner"
                                    item.count == 1 -> "· unique"
                                    else -> "· eliminated"
                                },
                                fontSize = 12.sp,
                                fontWeight = if (isWinnerRow) FontWeight.Bold else FontWeight.Normal,
                                color = if (isWinnerRow) EmeraldText else InkMuted
                            )
                        }
                    }
                }
            }
        }
    }
}
