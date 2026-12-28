package com.peachllc.alpha0

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.io.FileOutputStream

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    applyImmersiveMode()
    if (savedInstanceState == null) {
      queueOpenIntent(intent)
    }
  }

  override fun onResume() {
    super.onResume()
    applyImmersiveMode()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) applyImmersiveMode()
  }

  private fun applyImmersiveMode() {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowInsetsControllerCompat(window, window.decorView).run {
      hide(WindowInsetsCompat.Type.systemBars())
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    queueOpenIntent(intent)
  }

  private fun queueOpenIntent(intent: Intent?) {
    if (intent?.action != Intent.ACTION_VIEW) return
    val uri = intent.data ?: return
    Thread {
      try {
        val cacheDir = applicationContext.cacheDir
        val path = when (uri.scheme) {
          "file" -> uri.path
          "content" -> copyContentUri(uri, cacheDir)
          else -> null
        }
        if (!path.isNullOrBlank()) {
          writeQueueEntry(cacheDir, path)
        }
      } catch (_: Throwable) {
      }
    }.start()
  }

  private fun writeQueueEntry(cacheDir: File, path: String) {
    val queueDir = File(cacheDir, "alpha0-open-queue")
    if (!queueDir.exists() && !queueDir.mkdirs()) return
    val stamp = System.nanoTime()
    val temp = File(queueDir, ".tmp-$stamp")
    temp.writeText(path)
    if (!temp.renameTo(File(queueDir, "$stamp.queue"))) {
      temp.delete()
    }
  }

  private fun copyContentUri(uri: Uri, cacheDir: File): String? {
    var displayName: String? = null
    try {
      applicationContext.contentResolver.query(
        uri,
        arrayOf(OpenableColumns.DISPLAY_NAME),
        null,
        null,
        null
      )?.use { cursor ->
        if (cursor.moveToFirst()) {
          val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (index >= 0) displayName = cursor.getString(index)
        }
      }
    } catch (_: Throwable) {
    }
    val rawName = displayName ?: uri.lastPathSegment ?: "opened-file"
    val safeName = rawName
      .substringAfterLast('/')
      .substringAfterLast('\\')
      .replace(Regex("[^A-Za-z0-9._ -]"), "_")
      .take(120)
      .ifBlank { "opened-file" }
    val outputFile = File(cacheDir, "opened-${System.currentTimeMillis()}-$safeName")
    val input = applicationContext.contentResolver.openInputStream(uri) ?: return null
    input.use { source ->
      FileOutputStream(outputFile).use { destination ->
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
          val read = source.read(buffer)
          if (read < 0) break
          total += read
          if (total > 128L * 1024L * 1024L) return null
          destination.write(buffer, 0, read)
        }
      }
    }
    return outputFile.absolutePath
  }
}
