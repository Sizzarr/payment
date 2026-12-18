package id.pribadi.qrisnotifier

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Mengirim satu notifikasi ke server. WorkManager mengulang otomatis kalau
 * HP sedang offline atau server tidak bisa dihubungi.
 */
class SendWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    override fun doWork(): Result {
        val prefs = Prefs(applicationContext)
        val body = inputData.getString(KEY_BODY) ?: return Result.failure()
        val label = inputData.getString(KEY_LABEL) ?: ""
        if (prefs.serverUrl.isEmpty() || prefs.secret.isEmpty()) {
            prefs.log("Belum diatur: URL server / secret kosong")
            return Result.failure()
        }
        return try {
            val res = ServerClient.post(prefs, "/api/device/notification", body)
            when {
                res.code in 200..299 -> { prefs.log("Terkirim $label → ${summary(res.body)}"); Result.success() }
                res.code == 409 -> Result.success()
                res.code in 400..499 -> { prefs.log("Ditolak server (${res.code}) $label: ${res.body.take(120)}"); Result.failure() }
                else -> { prefs.log("Server error ${res.code}, dicoba lagi"); Result.retry() }
            }
        } catch (e: Exception) {
            prefs.log("Gagal kirim (${e.javaClass.simpleName}), dicoba lagi")
            Result.retry()
        }
    }

    private fun summary(json: String): String {
        val status = Regex("\"status\":\"(\\w+)\"").find(json)?.groupValues?.get(1)
        val order = Regex("\"order_id\":\"([\\w-]+)\"").find(json)?.groupValues?.get(1)
        return listOfNotNull(status, order).joinToString(" ").ifEmpty { "ok" }
    }

    companion object {
        private const val KEY_BODY = "body"
        private const val KEY_LABEL = "label"

        fun enqueue(context: Context, uniqueKey: String, body: String, label: String) {
            val req = OneTimeWorkRequestBuilder<SendWorker>()
                .setInputData(Data.Builder().putString(KEY_BODY, body).putString(KEY_LABEL, label).build())
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("notif-$uniqueKey", ExistingWorkPolicy.KEEP, req)
        }
    }
}
