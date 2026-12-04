package et.howlow.app.core.security

import android.content.Context
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityTokenRequest
import kotlinx.coroutines.suspendCancellableCoroutine
import java.security.MessageDigest
import kotlin.coroutines.resume

/**
 * Play Integrity API attestation helper.
 * Requests an integrity verdict bound to a request hash before sensitive bidding actions.
 */
class IntegrityHelper(private val context: Context) {
    @Volatile
    private var cachedToken: String? = null

    fun cachedTokenOrNull(): String? = cachedToken

    suspend fun requestAttestationToken(nonceInput: String): String? {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(nonceInput.toByteArray())
            .joinToString("") { "%02x".format(it) }

        return runCatching {
            suspendCancellableCoroutine { cont ->
                val manager = IntegrityManagerFactory.create(context)
                val req = IntegrityTokenRequest.builder()
                    .setNonce(digest)
                    .build()
                manager.requestIntegrityToken(req)
                    .addOnSuccessListener { resp ->
                        val token = resp.token()
                        cachedToken = token
                        if (cont.isActive) cont.resume(token)
                    }
                    .addOnFailureListener {
                        if (cont.isActive) cont.resume(null)
                    }
            }
        }.getOrNull()
    }
}
