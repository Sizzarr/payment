package id.pribadi.qrisnotifier

import android.app.Notification
import android.content.ComponentName
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.security.MessageDigest

/**
 * Dipanggil Android setiap ada notifikasi baru. Hanya notifikasi dari aplikasi
 * yang ada di daftar paket yang dikirim ke server. Pembacaan nominal dilakukan
 * di server (parsers.json) supaya bisa diubah tanpa build ulang aplikasi.
 */
class PaymentListenerService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val prefs = Prefs(this)
        val pkg = sbn.packageName
        val n = sbn.notification ?: return
        val extras = n.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString("\n")
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: lines
            ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""

        if (prefs.detectMode && pkg != packageName) {
            prefs.log("[deteksi] $pkg | ${title.take(40)} | ${text.take(60)}")
        }
        if (pkg !in prefs.packages) return
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (title.isBlank() && text.isBlank()) return

        // Kunci stabil untuk notifikasi ini supaya server bisa menolak duplikat.
        val key = sha256("$pkg|${n.`when`}|$title|$text")
        val body = JSONObject()
            .put("key", key)
            .put("package", pkg)
            .put("title", title)
            .put("text", text)
            .put("posted_at", sbn.postTime)
            .toString()
        SendWorker.enqueue(this, key, body, "${pkg.substringAfterLast('.')}: ${title.take(30)}")
    }

    override fun onListenerConnected() {
        Prefs(this).log("Listener notifikasi aktif")
    }

    override fun onListenerDisconnected() {
        Prefs(this).log("Listener terputus, mencoba menyambung ulang")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            requestRebind(ComponentName(this, PaymentListenerService::class.java))
        }
    }

    private fun sha256(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
}
