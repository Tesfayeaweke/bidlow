package et.howlow.app.ui.screens.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import et.howlow.app.core.network.HowlowApi
import et.howlow.app.core.network.LoginBody
import et.howlow.app.core.network.NetworkModule
import et.howlow.app.core.network.OtpRequestBody
import et.howlow.app.core.network.RegisterBody
import et.howlow.app.core.network.UserDto
import et.howlow.app.core.storage.SessionStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AuthUiState(
    val isRegisterMode: Boolean = false,
    val otpSent: Boolean = false,
    val isLoading: Boolean = false,
    val error: String? = null,
    val infoMessage: String? = null
)

class AuthViewModel(
    private val api: HowlowApi,
    private val sessionStore: SessionStore
) : ViewModel() {

    private val _uiState = MutableStateFlow(AuthUiState())
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()

    fun setMode(registerMode: Boolean) {
        _uiState.update {
            it.copy(isRegisterMode = registerMode, error = null, infoMessage = null)
        }
    }

    fun requestOtp(phone: String) {
        if (phone.isBlank()) {
            _uiState.update { it.copy(error = "Enter your Ethiopian mobile number first.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null, infoMessage = null) }
            runCatching { api.requestOtp(OtpRequestBody(phone = phone.trim())) }
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            isLoading = false,
                            otpSent = true,
                            infoMessage = "Verification code sent via SMS."
                        )
                    }
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(isLoading = false, error = NetworkModule.parseErrorMessage(err))
                    }
                }
        }
    }

    fun login(phone: String, pin: String, onAuthenticated: (String, UserDto) -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null) }
            runCatching { api.login(LoginBody(phone = phone.trim(), pin = pin.trim())) }
                .onSuccess { res ->
                    sessionStore.saveSession(res.token, res.user)
                    _uiState.update { it.copy(isLoading = false) }
                    onAuthenticated(res.token, res.user)
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(isLoading = false, error = NetworkModule.parseErrorMessage(err))
                    }
                }
        }
    }

    fun register(
        fullName: String,
        phone: String,
        pin: String,
        otpCode: String,
        ageConfirmed18Plus: Boolean,
        onAuthenticated: (String, UserDto) -> Unit
    ) {
        if (!ageConfirmed18Plus) {
            _uiState.update {
                it.copy(error = "You must confirm you are 18+ years old to register.")
            }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isLoading = true, error = null) }
            runCatching {
                api.register(
                    RegisterBody(
                        phone = phone.trim(),
                        fullName = fullName.trim(),
                        pin = pin.trim(),
                        otpCode = otpCode.trim(),
                        ageConfirmed18Plus = true,
                        countryCode = "ET"
                    )
                )
            }
                .onSuccess { res ->
                    sessionStore.saveSession(res.token, res.user)
                    _uiState.update { it.copy(isLoading = false) }
                    onAuthenticated(res.token, res.user)
                }
                .onFailure { err ->
                    _uiState.update {
                        it.copy(isLoading = false, error = NetworkModule.parseErrorMessage(err))
                    }
                }
        }
    }

    class Factory(
        private val api: HowlowApi,
        private val sessionStore: SessionStore
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return AuthViewModel(api, sessionStore) as T
        }
    }
}
