package et.howlow.app.ui.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.TrackChanges
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import coil.request.ImageRequest
import et.howlow.app.BuildConfig
import et.howlow.app.R
import et.howlow.app.core.network.AuctionDto
import et.howlow.app.ui.theme.AlertRedSoft
import et.howlow.app.ui.theme.AlertRedText
import et.howlow.app.ui.theme.CardSurface
import et.howlow.app.ui.theme.CategoryGeneral
import et.howlow.app.ui.theme.CategoryLaptops
import et.howlow.app.ui.theme.CategoryPhones
import et.howlow.app.ui.theme.CategoryVehicles
import et.howlow.app.ui.theme.EmeraldPrimary
import et.howlow.app.ui.theme.EmeraldSoft
import et.howlow.app.ui.theme.EmeraldText
import et.howlow.app.ui.theme.InkMuted
import et.howlow.app.ui.theme.InkSubtle
import et.howlow.app.ui.theme.ProductStageBg
import et.howlow.app.ui.theme.ScreenCanvas
import java.math.BigDecimal

@Composable
fun SoftCard(
    modifier: Modifier = Modifier,
    padding: Dp = 18.dp,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val cardModifier = modifier
        .fillMaxWidth()
        .shadow(
            elevation = 6.dp,
            shape = RoundedCornerShape(22.dp),
            ambientColor = Color(0x0D111827),
            spotColor = Color(0x0D111827)
        )
        .clip(RoundedCornerShape(22.dp))
        .background(CardSurface)
        .let { if (onClick != null) it.clickable(onClick = onClick) else it }
        .padding(padding)

    Column(modifier = cardModifier, content = content)
}

fun categoryColor(category: String): Color {
    return when (category.lowercase()) {
        "phones" -> CategoryPhones
        "laptops" -> CategoryLaptops
        "vehicles", "bajaj" -> CategoryVehicles
        else -> CategoryGeneral
    }
}

fun bundledPrizeDrawable(imageUrl: String?, title: String?): Int {
    val combined = "${imageUrl.orEmpty()} ${title.orEmpty()}".lowercase()
    return when {
        "macbook" in combined || "laptop" in combined -> R.drawable.macbook_air
        "bajaj" in combined || "rickshaw" in combined || "vehicle" in combined -> R.drawable.bajaj_re
        else -> R.drawable.galaxy_s24
    }
}

@Composable
fun PrizeImage(
    imageUrl: String?,
    title: String?,
    modifier: Modifier = Modifier,
    contentScale: ContentScale = ContentScale.Fit
) {
    val fallbackRes = bundledPrizeDrawable(imageUrl, title)
    val resolvedUrl = rememberResolvedImageUrl(imageUrl)

    if (resolvedUrl == null) {
        Image(
            painter = painterResource(id = fallbackRes),
            contentDescription = title,
            contentScale = contentScale,
            modifier = modifier
        )
    } else {
        SubcomposeAsyncImage(
            model = ImageRequest.Builder(LocalContext.current)
                .data(resolvedUrl)
                .crossfade(true)
                .build(),
            contentDescription = title,
            contentScale = contentScale,
            modifier = modifier,
            loading = {
                Image(
                    painter = painterResource(id = fallbackRes),
                    contentDescription = title,
                    contentScale = contentScale,
                    modifier = Modifier.fillMaxSize()
                )
            },
            error = {
                Image(
                    painter = painterResource(id = fallbackRes),
                    contentDescription = title,
                    contentScale = contentScale,
                    modifier = Modifier.fillMaxSize()
                )
            }
        )
    }
}

private fun rememberResolvedImageUrl(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    if (raw.startsWith("http://") || raw.startsWith("https://")) return raw
    val base = BuildConfig.API_BASE_URL.trimEnd('/')
    val path = raw.trimStart('/')
    return "$base/$path"
}

@Composable
fun BalanceSparkline(modifier: Modifier = Modifier) {
    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(50.dp)
    ) {
        val w = size.width
        val h = size.height
        drawLine(
            color = InkSubtle.copy(alpha = 0.45f),
            start = Offset(0f, h * 0.92f),
            end = Offset(w, h * 0.92f),
            strokeWidth = 2f,
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 8f), 0f)
        )

        val points = listOf(
            0.01f to 0.86f,
            0.06f to 0.56f,
            0.12f to 0.80f,
            0.18f to 0.28f,
            0.25f to 0.24f,
            0.32f to 0.68f,
            0.40f to 0.44f,
            0.49f to 0.40f,
            0.58f to 0.26f,
            0.66f to 0.38f,
            0.74f to 0.25f,
            0.84f to 0.48f
        )

        val path = Path().apply {
            moveTo(points.first().first * w, points.first().second * h)
            for (i in 1 until points.size) {
                val prev = points[i - 1]
                val curr = points[i]
                val midX = ((prev.first + curr.first) / 2f) * w
                cubicTo(
                    midX,
                    prev.second * h,
                    midX,
                    curr.second * h,
                    curr.first * w,
                    curr.second * h
                )
            }
        }
        drawPath(
            path = path,
            color = EmeraldPrimary,
            style = Stroke(width = 5f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        )

        val last = points.last()
        val endCenter = Offset(last.first * w, last.second * h)
        drawCircle(
            color = EmeraldPrimary.copy(alpha = 0.18f),
            radius = 16f,
            center = endCenter
        )
        drawCircle(
            color = EmeraldPrimary,
            radius = 7f,
            center = endCenter
        )
    }
}

@Composable
fun CategoryDonutChart(
    auctions: List<AuctionDto>,
    centerValueText: String,
    centerSubtitle: String,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier.size(120.dp),
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val strokePx = 15.dp.toPx()
            val inset = strokePx / 2f
            val arcSize = Size(size.width - strokePx, size.height - strokePx)
            val topLeft = Offset(inset, inset)

            if (auctions.isEmpty()) {
                drawArc(
                    color = ProductStageBg,
                    startAngle = 0f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = strokePx)
                )
                return@Canvas
            }

            val total = auctions.fold(BigDecimal.ZERO) { acc, a -> acc + a.prizeValue }
            val safeTotal = if (total > BigDecimal.ZERO) total else BigDecimal.ONE
            val gapDeg = if (auctions.size > 1) 4f else 0f
            var startAngle = -90f

            auctions.forEach { auction ->
                val ratio = auction.prizeValue.toFloat() / safeTotal.toFloat()
                val sweep = (ratio * 360f - gapDeg).coerceAtLeast(10f)
                drawArc(
                    color = categoryColor(auction.category),
                    startAngle = startAngle,
                    sweepAngle = sweep,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = strokePx, cap = StrokeCap.Butt)
                )
                startAngle += sweep + gapDeg
            }
        }

        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = centerValueText,
                style = MaterialTheme.typography.titleLarge.copy(
                    fontWeight = FontWeight.ExtraBold,
                    fontFeatureSettings = "tnum"
                ),
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = centerSubtitle,
                style = MaterialTheme.typography.labelSmall,
                color = InkSubtle
            )
        }
    }
}

@Composable
fun SkeletonCard(height: Dp = 96.dp) {
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(
        initialValue = 0.35f,
        targetValue = 0.75f,
        animationSpec = infiniteRepeatable(
            animation = tween(750),
            repeatMode = RepeatMode.Reverse
        ),
        label = "skeletonAlpha"
    )
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(22.dp))
            .background(CardSurface.copy(alpha = alpha))
    )
}

@Composable
fun RetryBanner(
    message: String,
    onRetry: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = AlertRedSoft,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = message,
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
                color = AlertRedText,
                modifier = Modifier.weight(1f)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Button(
                onClick = onRetry,
                colors = ButtonDefaults.buttonColors(
                    containerColor = AlertRedText,
                    contentColor = Color.White
                ),
                shape = RoundedCornerShape(10.dp)
            ) {
                Text(stringResource(R.string.retry), fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

enum class MainTab {
    HOME, TRANSACTIONS, AUCTIONS, PROFILE
}

@Composable
fun FloatingBottomDock(
    activeTab: MainTab,
    userInitial: String,
    onSelectTab: (MainTab) -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(ScreenCanvas.copy(alpha = 0.92f))
            .padding(horizontal = 14.dp, vertical = 12.dp)
    ) {
        Surface(
            shape = RoundedCornerShape(26.dp),
            color = CardSurface,
            shadowElevation = 10.dp,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 6.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.SpaceAround,
                verticalAlignment = Alignment.CenterVertically
            ) {
                DockTabItem(
                    label = stringResource(R.string.nav_home),
                    selected = activeTab == MainTab.HOME,
                    onClick = { onSelectTab(MainTab.HOME) }
                ) { tint ->
                    Icon(Icons.Outlined.Home, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp))
                }
                DockTabItem(
                    label = stringResource(R.string.nav_transactions),
                    selected = activeTab == MainTab.TRANSACTIONS,
                    onClick = { onSelectTab(MainTab.TRANSACTIONS) }
                ) { tint ->
                    Icon(Icons.Outlined.Description, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp))
                }
                DockTabItem(
                    label = stringResource(R.string.nav_auctions),
                    selected = activeTab == MainTab.AUCTIONS,
                    onClick = { onSelectTab(MainTab.AUCTIONS) }
                ) { tint ->
                    Icon(Icons.Outlined.TrackChanges, contentDescription = null, tint = tint, modifier = Modifier.size(20.dp))
                }
                DockTabItem(
                    label = stringResource(R.string.nav_profile),
                    selected = activeTab == MainTab.PROFILE,
                    onClick = { onSelectTab(MainTab.PROFILE) }
                ) { _ ->
                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(CircleShape)
                            .background(EmeraldSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = userInitial,
                            color = EmeraldText,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DockTabItem(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    iconContent: @Composable (Color) -> Unit
) {
    val color = if (selected) EmeraldPrimary else InkSubtle
    Column(
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        iconContent(color)
        Text(
            text = label,
            fontSize = 10.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = if (selected) EmeraldPrimary else InkMuted
        )
    }
}
