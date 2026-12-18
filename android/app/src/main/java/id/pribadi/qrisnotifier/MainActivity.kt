package id.pribadi.qrisnotifier

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var status: TextView
    private lateinit var log: TextView
    private lateinit var serverUrl: EditText
    private lateinit var secret: EditText
    private lateinit var packages: EditText
    private lateinit var detectMode: CheckBox

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = Prefs(this)

        status = view(R.id.status)
        log = view(R.id.log)
        serverUrl = view(R.id.serverUrl)
        secret = view(R.id.secret)
        packages = view(R.id.packages)
        detectMode = view(R.id.detectMode)

        serverUrl.setText(prefs.serverUrl)
        secret.setText(prefs.secret)
        packages.setText(prefs.packagesRaw)
        detectMode.isChecked = prefs.detectMode
        view<TextView>(R.id.deviceId).text = "ID perangkat: ${prefs.deviceId}"

        view<Button>(R.id.btnAccess).setOnClickListener {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
        view<Button>(R.id.btnBattery).setOnClickListener { requestIgnoreBattery() }
        view<Button>(R.id.btnSave).setOnClickListener { save(); toast("Tersimpan") }
        view<Button>(R.id.btnTest).setOnClickListener { save(); testConnection() }
        view<Button>(R.id.btnRefresh).setOnClickListener { refresh() }
        view<Button>(R.id.btnClear).setOnClickListener { prefs.clearLog(); refresh() }
        detectMode.setOnCheckedChangeListener { _, checked -> prefs.detectMode = checked }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun save() {
        prefs.serverUrl = serverUrl.text.toString()
        prefs.secret = secret.text.toString()
        prefs.packagesRaw = packages.text.toString()
        prefs.detectMode = detectMode.isChecked
    }

    private fun refresh() {
        val enabled = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        val batteryOk = pm.isIgnoringBatteryOptimizations(packageName)
        val problems = mutableListOf<String>()
        if (!enabled) problems += "akses notifikasi belum diizinkan"
        if (!batteryOk) problems += "optimasi baterai masih aktif"
        if (prefs.serverUrl.isEmpty() || prefs.secret.isEmpty()) problems += "URL server / secret belum diisi"
        if (prefs.serverUrl.startsWith("http://")) problems += "server pakai http (hanya untuk uji coba lokal)"
        if (problems.isEmpty()) {
            status.text = "✓ Siap memantau ${prefs.packages.size} aplikasi"
            status.setBackgroundColor(Color.parseColor("#DCF5E3"))
        } else {
            status.text = "Perlu dicek: " + problems.joinToString("; ")
            status.setBackgroundColor(Color.parseColor("#FFF4D6"))
        }
        log.text = prefs.logText().ifEmpty { "(kosong)" }
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBattery() {
        try {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        } catch (e: Exception) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    private fun testConnection() {
        if (prefs.serverUrl.isEmpty() || prefs.secret.isEmpty()) { toast("Isi URL server dan secret dulu"); return }
        thread {
            val msg = try {
                val res = ServerClient.post(prefs, "/api/device/ping", "{}")
                if (res.code == 200) "Koneksi OK, tanda tangan cocok" else "Gagal (${res.code}): ${res.body.take(120)}"
            } catch (e: Exception) {
                "Tidak bisa menghubungi server: ${e.message}"
            }
            prefs.log("Tes koneksi: $msg")
            runOnUiThread { toast(msg); refresh() }
        }
    }

    private fun <T : View> view(id: Int): T = findViewById<T>(id)!!

    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_LONG).show()
}
