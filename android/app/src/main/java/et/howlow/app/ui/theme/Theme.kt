package et.howlow.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

private val HowlowColorScheme = lightColorScheme(
    primary = EmeraldPrimary,
    onPrimary = CardSurface,
    primaryContainer = EmeraldSoft,
    onPrimaryContainer = EmeraldText,
    secondary = MintBackdrop,
    onSecondary = InkPrimary,
    background = ScreenCanvas,
    onBackground = InkPrimary,
    surface = CardSurface,
    onSurface = InkPrimary,
    surfaceVariant = ProductStageBg,
    onSurfaceVariant = InkMuted,
    error = AlertRed,
    errorContainer = AlertRedSoft,
    onErrorContainer = AlertRedText
)

@Composable
fun HowlowTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = HowlowColorScheme,
        typography = HowlowTypography,
        content = content
    )
}
