package id.pribadi.qrisnotifier

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

object Signer {
    /** hex(HMAC_SHA256(secret, "$timestamp.$body")) — harus sama dengan cara server memverifikasi. */
    fun sign(secret: String, timestamp: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal("$timestamp.$body".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
    }
}
