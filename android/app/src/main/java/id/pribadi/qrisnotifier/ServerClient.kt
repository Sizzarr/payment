package id.pribadi.qrisnotifier

import java.net.HttpURLConnection
import java.net.URL

data class ServerResponse(val code: Int, val body: String)

/** Kirim POST bertanda tangan ke server gateway. Panggil dari thread latar. */
object ServerClient {
    fun post(prefs: Prefs, path: String, body: String): ServerResponse {
        val ts = (System.currentTimeMillis() / 1000).toString()
        val sig = Signer.sign(prefs.secret, ts, body)
        val conn = URL(prefs.serverUrl + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 15_000
            conn.readTimeout = 15_000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.setRequestProperty("X-Device-Id", prefs.deviceId)
            conn.setRequestProperty("X-Timestamp", ts)
            conn.setRequestProperty("X-Signature", sig)
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            return ServerResponse(code, text)
        } finally {
            conn.disconnect()
        }
    }
}
