package et.howlow.app.ui.screens.profile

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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import et.howlow.app.R
import et.howlow.app.core.money.MoneyFormatter
import et.howlow.app.ui.MainUiState
import et.howlow.app.ui.components.SoftCard
import et.howlow.app.ui.theme.AlertRedSoft
import et.howlow.app.ui.theme.AlertRedText
import et.howlow.app.ui.theme.CardSurface
import et.howlow.app.ui.theme.EmeraldPrimary
import et.howlow.app.ui.theme.EmeraldSoft
import et.howlow.app.ui.theme.EmeraldText
import et.howlow.app.ui.theme.InkMuted
import et.howlow.app.ui.theme.InkPrimary
import et.howlow.app.ui.theme.ScreenCanvas
import et.howlow.app.ui.theme.TabularNumberStyle
import java.math.BigDecimal

@Composable
fun ProfileScreen(
    state: MainUiState,
    onOpenTopUp: () -> Unit,
    onSelectLanguage: (String) -> Unit,
    onLogout: () -> Unit
) {
    val user = state.user
    val initial = user?.name?.firstOrNull()?.uppercase() ?: "H"

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenCanvas),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            SoftCard(padding = 18.dp) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .background(EmeraldSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = initial,
                            fontSize = 20.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = EmeraldText
                        )
                    }
                    Spacer(modifier = Modifier.width(14.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = user?.name ?: "Player",
                            style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp),
                            color = InkPrimary
                        )
                        Text(
                            text = user?.phone ?: "",
                            style = TabularNumberStyle.copy(fontSize = 12.sp),
                            color = InkMuted
                        )
                        Surface(
                            shape = RoundedCornerShape(99.dp),
                            color = EmeraldSoft
                        ) {
                            Text(
                                text = "✓ ${stringResource(R.string.verified_18_badge)}",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = EmeraldText,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }
        }

        item {
            SoftCard(padding = 16.dp) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = stringResource(R.string.available_balance),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = InkMuted
                    )
                    Text(
                        text = MoneyFormatter.formatEtb(user?.balance ?: BigDecimal.ZERO),
                        style = TabularNumberStyle.copy(fontSize = 18.sp, fontWeight = FontWeight.ExtraBold),
                        color = EmeraldPrimary
                    )
                }
                Spacer(modifier = Modifier.height(10.dp))
                Button(
                    onClick = onOpenTopUp,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = EmeraldPrimary,
                        contentColor = Color.White
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp)
                ) {
                    Text(
                        text = stringResource(R.string.add_credits_cta),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        item {
            SoftCard(padding = 16.dp) {
                Text(
                    text = stringResource(R.string.provably_fair_status),
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 13.sp),
                    color = InkPrimary
                )
                Spacer(modifier = Modifier.height(8.dp))
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = ScreenCanvas,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = if (state.wsConnected) {
                            "● Live WebSocket + Redis Lua Engine Connected (SHA-256 Audit Active)"
                        } else {
                            "○ Reconnecting to real-time bidding server..."
                        },
                        fontSize = 11.sp,
                        color = if (state.wsConnected) EmeraldText else InkMuted,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }
        }

        item {
            SoftCard(padding = 16.dp) {
                Text(
                    text = stringResource(R.string.language_label),
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 13.sp),
                    color = InkPrimary
                )
                Spacer(modifier = Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    LangChip(
                        label = "English",
                        selected = state.language == "en",
                        onClick = { onSelectLanguage("en") },
                        modifier = Modifier.weight(1f)
                    )
                    LangChip(
                        label = "አማርኛ",
                        selected = state.language == "am",
                        onClick = { onSelectLanguage("am") },
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        item {
            SoftCard(padding = 0.dp, onClick = onLogout) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 14.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = stringResource(R.string.log_out),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = AlertRedText
                    )
                }
            }
        }
    }
}

@Composable
private fun LangChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) EmeraldPrimary else ScreenCanvas)
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = if (selected) Color.White else InkPrimary
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TopUpBottomSheet(
    error: String?,
    onDismiss: () -> Unit,
    onSelectPayment: (amount: String, method: String) -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedAmount by remember { mutableStateOf("100.00") }

    val providers = listOf(
        "telebirr" to "Telebirr",
        "cbebirr" to "CBE Birr (Chapa)",
        "mpesa" to "M-Pesa Ethiopia",
        "arifpay" to "ArifPay",
        "santimpay" to "SantimPay"
    )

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
                Text(
                    text = stringResource(R.string.top_up_credits),
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 16.sp),
                    color = InkPrimary
                )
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

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("50.00", "100.00", "250.00", "500.00").forEach { preset ->
                    val active = selectedAmount == preset
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (active) EmeraldPrimary else EmeraldSoft)
                            .clickable { selectedAmount = preset }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "+${preset.substringBefore('.')}",
                            style = TabularNumberStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
                            color = if (active) Color.White else EmeraldText
                        )
                    }
                }
            }

            OutlinedTextField(
                value = selectedAmount,
                onValueChange = { selectedAmount = it },
                singleLine = true,
                label = { Text("ETB Amount (1 Credit = 1 ETB)", fontSize = 11.sp) },
                textStyle = TabularNumberStyle.copy(fontSize = 16.sp, fontWeight = FontWeight.Bold),
                shape = RoundedCornerShape(13.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = Color.White,
                    unfocusedContainerColor = ScreenCanvas,
                    focusedBorderColor = EmeraldPrimary,
                    unfocusedBorderColor = Color.Transparent
                ),
                modifier = Modifier.fillMaxWidth()
            )

            error?.let {
                Surface(shape = RoundedCornerShape(12.dp), color = AlertRedSoft, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = it,
                        color = AlertRedText,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                providers.forEach { (methodKey, displayName) ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(EmeraldSoft)
                            .clickable { onSelectPayment(selectedAmount, methodKey) }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = displayName,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = EmeraldText
                        )
                        Text(
                            text = "+${selectedAmount} ETB →",
                            style = TabularNumberStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
                            color = EmeraldPrimary
                        )
                    }
                }
            }
        }
    }
}
