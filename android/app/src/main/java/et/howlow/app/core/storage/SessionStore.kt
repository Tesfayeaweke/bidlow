package et.howlow.app.core.storage

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import et.howlow.app.core.network.NetworkModule
import et.howlow.app.core.network.UserDto

class SessionStore(context: Context) {
    private val prefs: SharedPreferences = createPrefs(context)

    private fun createPrefs(context: Context): SharedPreferences {
        return runCatching {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                "howlow_secure_prefs",
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        }.getOrElse {
            context.getSharedPreferences("howlow_prefs_fallback", Context.MODE_PRIVATE)
        }
    }

    fun saveSession(token: String, user: UserDto) {
        val userJson = NetworkModule.json.encodeToString(UserDto.serializer(), user)
        prefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_USER, userJson)
            .apply()
    }

    fun updateUser(user: UserDto) {
        val userJson = NetworkModule.json.encodeToString(UserDto.serializer(), user)
        prefs.edit().putString(KEY_USER, userJson).apply()
    }

    fun getToken(): String? = prefs.getString(KEY_TOKEN, null)

    fun getUser(): UserDto? {
        val raw = prefs.getString(KEY_USER, null) ?: return null
        return runCatching {
            NetworkModule.json.decodeFromString(UserDto.serializer(), raw)
        }.getOrNull()
    }

    fun setLanguage(langCode: String) {
        prefs.edit().putString(KEY_LANG, langCode).apply()
    }

    fun getLanguage(): String = prefs.getString(KEY_LANG, "en") ?: "en"

    fun clearSession() {
        prefs.edit()
            .remove(KEY_TOKEN)
            .remove(KEY_USER)
            .apply()
    }

    companion object {
        private const val KEY_TOKEN = "jwt_token"
        private const val KEY_USER = "user_json"
        private const val KEY_LANG = "app_language"
    }
}
