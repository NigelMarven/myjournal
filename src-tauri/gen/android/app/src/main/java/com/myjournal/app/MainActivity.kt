package com.myjournal.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import kotlin.math.atan2
import kotlin.math.sqrt
import org.json.JSONObject

class MainActivity : TauriActivity(), SensorEventListener {
  private var currentWebView: WebView? = null
  @Volatile private var pendingApkFile: File? = null
  private var sensorManager: SensorManager? = null
  private var tiltSensor: Sensor? = null
  private var lastGyroEmitMs: Long = 0L
  private val rotMatrix = FloatArray(9)
  private val orientAngles = FloatArray(3)
  private var notifIdCounter: Int = 1000

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.BLACK),
      navigationBarStyle = SystemBarStyle.dark(Color.BLACK)
    )
    super.onCreate(savedInstanceState)
    window.decorView.setBackgroundColor(Color.BLACK)

    // Keep the entire WebView (including position:fixed modals and bottom bars)
    // strictly inside safe system-bar / cutout / keyboard bounds over a pure black frame.
    val contentView = findViewById<View>(android.R.id.content)
    contentView.setBackgroundColor(Color.BLACK)
    ViewCompat.setOnApplyWindowInsetsListener(contentView) { v, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val bottomPad = maxOf(bars.bottom, ime.bottom)
      v.setPadding(bars.left, bars.top, bars.right, bottomPad)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(contentView)

    ensureNotificationChannel()
    val sm = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    sensorManager = sm
    tiltSensor = sm?.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
      ?: sm?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
      ?: sm?.getDefaultSensor(Sensor.TYPE_GRAVITY)

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = currentWebView
        if (wv == null) {
          moveTaskToBack(true)
          return
        }
        wv.evaluateJavascript("window.__myjournalHandleBack ? window.__myjournalHandleBack() : false") { result ->
          if (result != "true") {
            runOnUiThread { moveTaskToBack(true) }
          }
        }
      }
    })
  }

  override fun onResume() {
    super.onResume()
    tiltSensor?.let { s ->
      sensorManager?.registerListener(this, s, SensorManager.SENSOR_DELAY_GAME)
    }
    val apk = pendingApkFile
    if (apk != null && apk.exists()) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
        pendingApkFile = null
        launchApkInstaller(apk)
      }
    }
  }

  override fun onPause() {
    super.onPause()
    sensorManager?.unregisterListener(this)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    // no-op
  }

  override fun onSensorChanged(event: SensorEvent?) {
    val ev = event ?: return
    val wv = currentWebView ?: return
    val now = System.currentTimeMillis()
    if (now - lastGyroEmitMs < 16L) return
    lastGyroEmitMs = now

    val rollDeg: Float
    val pitchDeg: Float
    if (ev.sensor.type == Sensor.TYPE_GRAVITY && ev.values.size >= 3) {
      val gx = ev.values[0]
      val gy = ev.values[1]
      val gz = ev.values[2]
      rollDeg = Math.toDegrees(atan2(-gx.toDouble(), gz.toDouble())).toFloat()
      pitchDeg = Math.toDegrees(atan2(gy.toDouble(), sqrt((gx * gx + gz * gz).toDouble()))).toFloat()
    } else if (ev.values.size >= 3) {
      SensorManager.getRotationMatrixFromVector(rotMatrix, ev.values)
      SensorManager.getOrientation(rotMatrix, orientAngles)
      pitchDeg = Math.toDegrees(orientAngles[1].toDouble()).toFloat()
      rollDeg = Math.toDegrees(orientAngles[2].toDouble()).toFloat()
    } else {
      return
    }

    val js = String.format(
      Locale.US,
      "window.__myjournalGyro && window.__myjournalGyro(%.2f, %.2f);",
      rollDeg,
      pitchDeg
    )
    wv.post { wv.evaluateJavascript(js, null) }
  }

  private fun ensureNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      val ch = NotificationChannel(
        "myjournal_alerts",
        "MyJournal Напоминания",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Уведомления фокус-таймера, вечерней оценки и дедлайнов"
      }
      nm.createNotificationChannel(ch)
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    currentWebView = webView
    webView.setBackgroundColor(Color.BLACK)
    webView.addJavascriptInterface(AndroidBridge(), "MyJournalAndroid")
    findViewById<View>(android.R.id.content)?.let { ViewCompat.requestApplyInsets(it) }
  }

  private fun evalJs(js: String) {
    val wv = currentWebView ?: return
    wv.post { wv.evaluateJavascript(js, null) }
  }

  private fun emitUpdateStatus(status: String, message: String) {
    evalJs(
      "window.__myjournalUpdateStatus && window.__myjournalUpdateStatus(${JSONObject.quote(status)}, ${JSONObject.quote(message)});"
    )
  }

  private fun isAllowedGithubUrl(raw: String): Boolean {
    return try {
      val u = URL(raw)
      if (!u.protocol.equals("https", ignoreCase = true)) return false
      val host = (u.host ?: "").lowercase()
      host == "github.com" || host.endsWith(".githubusercontent.com")
    } catch (_: Throwable) {
      false
    }
  }

  private fun launchApkInstaller(apkFile: File) {
    runOnUiThread {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
          pendingApkFile = apkFile
          emitUpdateStatus("permission", "Разреши установку для MyJournal и вернись назад — установка запустится автоматически")
          val settingsIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
            data = Uri.parse("package:$packageName")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          startActivity(settingsIntent)
          return@runOnUiThread
        }
        val uri = FileProvider.getUriForFile(
          this@MainActivity,
          "${packageName}.fileprovider",
          apkFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        emitUpdateStatus("installing", "")
        startActivity(installIntent)
      } catch (t: Throwable) {
        emitUpdateStatus("error", t.message ?: "Ошибка запуска установщика")
      }
    }
  }

  inner class AndroidBridge {
    @JavascriptInterface
    fun setKeepScreenOn(keepOn: Boolean) {
      runOnUiThread {
        if (keepOn) {
          window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
          window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
      }
    }

    @JavascriptInterface
    fun shareFile(filename: String, content: String, title: String): Boolean {
      return try {
        val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_")
          .ifBlank { "myjournal-backup.json" }
        val dir = File(cacheDir, "backups").apply { mkdirs() }
        val outFile = File(dir, safeName)
        outFile.writeText(content, Charsets.UTF_8)

        val uri = FileProvider.getUriForFile(
          this@MainActivity,
          "${packageName}.fileprovider",
          outFile
        )
        val mime = if (safeName.endsWith(".json", ignoreCase = true)) {
          "application/json"
        } else {
          "text/plain"
        }
        val intent = Intent(Intent.ACTION_SEND).apply {
          type = mime
          putExtra(Intent.EXTRA_STREAM, uri)
          putExtra(Intent.EXTRA_SUBJECT, title)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        runOnUiThread {
          startActivity(Intent.createChooser(intent, title))
        }
        true
      } catch (_: Throwable) {
        false
      }
    }

    @JavascriptInterface
    fun downloadAndInstallApk(urlStr: String, filename: String): Boolean {
      return downloadAndInstallApk(urlStr, filename, "")
    }

    @JavascriptInterface
    fun downloadAndInstallApk(urlStr: String, filename: String, expectedSha256: String): Boolean {
      if (!isAllowedGithubUrl(urlStr)) {
        emitUpdateStatus("error", "Разрешены только HTTPS-ссылки с github.com")
        return false
      }
      val cleanSha = expectedSha256.trim().lowercase()
      if (cleanSha.isNotEmpty() && !Regex("^[0-9a-f]{64}$").matches(cleanSha)) {
        emitUpdateStatus("error", "Некорректный формат SHA-256 контрольной суммы")
        return false
      }
      Thread {
        var apkFile: File? = null
        try {
          var currentUrl = urlStr
          var conn: HttpURLConnection? = null
          for (hop in 0..5) {
            if (!isAllowedGithubUrl(currentUrl)) {
              throw IllegalStateException("Перенаправление на неразрешённый адрес")
            }
            val c = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
              instanceFollowRedirects = false
              connectTimeout = 20000
              readTimeout = 30000
              setRequestProperty("User-Agent", "MyJournal-Android-Updater/1.1")
            }
            val code = c.responseCode
            if (code in 300..399) {
              val loc = c.getHeaderField("Location")
              c.disconnect()
              if (loc.isNullOrBlank()) throw IllegalStateException("Пустой редирект")
              currentUrl = URL(URL(currentUrl), loc).toString()
            } else {
              conn = c
              break
            }
          }
          val activeConn = conn ?: throw IllegalStateException("Слишком много перенаправлений")
          if (activeConn.responseCode !in 200..299) {
            val code = activeConn.responseCode
            activeConn.disconnect()
            throw IllegalStateException("Сервер вернул код $code")
          }

          val total = activeConn.contentLengthLong.coerceAtLeast(0L)
          val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .ifBlank { "MyJournal-update.apk" }
          val dir = File(cacheDir, "updates").apply { mkdirs() }
          dir.listFiles()?.forEach { old -> old.delete() }
          val targetFile = File(dir, safeName)
          apkFile = targetFile

          val md = MessageDigest.getInstance("SHA-256")
          val header = ByteArray(4)
          var headerFilled = 0

          activeConn.inputStream.use { input ->
            FileOutputStream(targetFile).use { output ->
              val buf = ByteArray(32 * 1024)
              var downloaded = 0L
              var lastEmit = 0L
              while (true) {
                val read = input.read(buf)
                if (read < 0) break
                if (headerFilled < 4) {
                  val take = minOf(4 - headerFilled, read)
                  System.arraycopy(buf, 0, header, headerFilled, take)
                  headerFilled += take
                }
                md.update(buf, 0, read)
                output.write(buf, 0, read)
                downloaded += read
                val now = System.currentTimeMillis()
                if (now - lastEmit >= 120 || (total > 0 && downloaded >= total)) {
                  lastEmit = now
                  val pct = if (total > 0) ((downloaded * 100L) / total).toInt().coerceIn(0, 100) else 0
                  evalJs("window.__myjournalUpdateProgress && window.__myjournalUpdateProgress($pct, $downloaded, $total);")
                }
              }
            }
          }
          activeConn.disconnect()

          val isZip = headerFilled == 4 &&
            header[0] == 0x50.toByte() && header[1] == 0x4B.toByte() &&
            header[2] == 0x03.toByte() && header[3] == 0x04.toByte()
          if (!isZip || targetFile.length() < 100_000L) {
            targetFile.delete()
            throw IllegalStateException("Скачанный APK повреждён или не является установочным файлом")
          }

          if (cleanSha.isNotEmpty()) {
            val actualSha = md.digest().joinToString("") { "%02x".format(it) }
            if (actualSha != cleanSha) {
              targetFile.delete()
              throw IllegalStateException("Контрольная сумма SHA-256 APK не совпала — установка отменена")
            }
          }
          launchApkInstaller(targetFile)
        } catch (t: Throwable) {
          apkFile?.delete()
          emitUpdateStatus("error", t.message ?: "Ошибка загрузки APK")
        }
      }.start()
      return true
    }

    @JavascriptInterface
    fun moveToBackground() {
      runOnUiThread { moveTaskToBack(true) }
    }

    @JavascriptInterface
    fun requestNotificationPermission(): Boolean {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        val granted = ContextCompat.checkSelfPermission(
          this@MainActivity,
          Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
          runOnUiThread {
            ActivityCompat.requestPermissions(
              this@MainActivity,
              arrayOf(Manifest.permission.POST_NOTIFICATIONS),
              2077
            )
          }
          return false
        }
      }
      return true
    }

    @JavascriptInterface
    fun showNotification(title: String, body: String): Boolean {
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          val granted = ContextCompat.checkSelfPermission(
            this@MainActivity,
            Manifest.permission.POST_NOTIFICATIONS
          ) == PackageManager.PERMISSION_GRANTED
          if (!granted) return false
        }
        ensureNotificationChannel()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
        val openIntent = Intent(this@MainActivity, MainActivity::class.java).apply {
          flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
          PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pi = PendingIntent.getActivity(this@MainActivity, 0, openIntent, piFlags)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          Notification.Builder(this@MainActivity, "myjournal_alerts")
        } else {
          @Suppress("DEPRECATION")
          Notification.Builder(this@MainActivity)
        }
        val notif = builder
          .setSmallIcon(android.R.drawable.ic_dialog_info)
          .setContentTitle(title.ifBlank { "MyJournal" })
          .setContentText(body)
          .setStyle(Notification.BigTextStyle().bigText(body))
          .setAutoCancel(true)
          .setContentIntent(pi)
          .build()
        notifIdCounter += 1
        nm.notify(notifIdCounter, notif)
        true
      } catch (_: Throwable) {
        false
      }
    }
  }
}
