package id.pribadi.qrisnotifier

import android.content.Context
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

/** Pengaturan aplikasi + log singkat, disimpan di SharedPreferences (hanya di HP ini). */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("config", Context.MODE_PRIVATE)

    var serverUrl: String
        get() = sp.getString("server_url", "") ?: ""
        set(v) = sp.edit().putString("server_url", v.trim().trimEnd('/')).apply()

    var secret: String
        get() = sp.getString("secret", "") ?: ""
        set(v) = sp.edit().putString("secret", v.trim()).apply()

    val deviceId: String
        get() {
            sp.getString("device_id", null)?.let { return it }
            val id = "${Build.MODEL}-${UUID.randomUUID().toString().take(6)}".replace(" ", "_")
            sp.edit().putString("device_id", id).apply()
            return id
        }

    /** Nama paket aplikasi yang notifikasinya dikirim ke server, dipisah koma. */
    var packagesRaw: String
        get() = sp.getString("packages", DEFAULT_PACKAGES) ?: DEFAULT_PACKAGES
        set(v) = sp.edit().putString("packages", v).apply()

    val packages: Set<String>
        get() = packagesRaw.split(',', '\n', ' ').map { it.trim() }.filter { it.isNotEmpty() }.toSet()

    /** Mode deteksi: catat nama paket dari SEMUA notifikasi (hanya di HP, tidak dikirim). */
    var detectMode: Boolean
        get() = sp.getBoolean("detect_mode", false)
        set(v) = sp.edit().putBoolean("detect_mode", v).apply()

    fun log(message: String) {
        val arr = JSONArray(sp.getString("log", "[]"))
        val time = SimpleDateFormat("dd/MM HH:mm:ss", Locale.getDefault()).format(Date())
        val next = JSONArray().put(JSONObject().put("t", time).put("m", message))
        for (i in 0 until minOf(arr.length(), MAX_LOG - 1)) next.put(arr.get(i))
        sp.edit().putString("log", next.toString()).apply()
    }

    fun logText(): String {
        val arr = JSONArray(sp.getString("log", "[]"))
        return (0 until arr.length()).joinToString("\n") {
            val o = arr.getJSONObject(it)
            "${o.getString("t")}  ${o.getString("m")}"
        }
    }

    fun clearLog() = sp.edit().putString("log", "[]").apply()

    companion object {
        const val MAX_LOG = 60
        // Perkiraan nama paket; pastikan lewat Mode Deteksi di HP kamu.
        const val DEFAULT_PACKAGES = "id.dana, id.dana.business"
    }
}
