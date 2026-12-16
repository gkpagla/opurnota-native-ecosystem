package app.opurnota.call

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** A downloaded APK is never installed silently: the Android installer asks the user.
 * Before handing it off, verify bytes, package, newer version and current signing certificate. */
object ApkUpdates {
  @Synchronized fun downloadAndInstall(c: Context, source: String, sha256: String, size: Long, version: Long): String {
    require(URL(source).protocol == "https" && sha256.matches(Regex("[a-f0-9]{64}")) && size in 1..536870912L) { "আপডেটের তথ্য সঠিক নয়" }
    val dir = File(c.cacheDir, "updates").apply { mkdirs() }
    val apk = File(dir, "$sha256.apk")
    fun hash(file: File): String {
      val digest = MessageDigest.getInstance("SHA-256")
      file.inputStream().buffered().use { input ->
        val buffer = ByteArray(65536)
        while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) }
      }
      return digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
    }
    if (!apk.exists() || apk.length() != size || hash(apk) != sha256) {
      val partial = File(dir, "$sha256.part")
      val conn = URL(source).openConnection() as HttpURLConnection
      try {
        conn.connectTimeout = 15000; conn.readTimeout = 30000
        check(conn.responseCode == 200) { "আপডেট ডাউনলোড করা যায়নি" }
        conn.inputStream.use { input -> partial.outputStream().buffered().use { output ->
          val buffer = ByteArray(65536); var total = 0L
          while (true) {
            val n = input.read(buffer); if (n < 0) break
            total += n; check(total <= size) { "আপডেটের আকার সঠিক নয়" }
            output.write(buffer, 0, n)
          }
        } }
        check(partial.length() == size && hash(partial) == sha256) { "আপডেট যাচাই হয়নি। আবার চেষ্টা করুন" }
        check(partial.renameTo(apk)) { "আপডেট সংরক্ষণ করা যায়নি" }
      } finally { conn.disconnect(); partial.delete() }
    }
    val pm = c.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    @Suppress("DEPRECATION")
    val archive = pm.getPackageArchiveInfo(apk.absolutePath, flags) ?: error("আপডেট ফাইল সঠিক নয়")
    @Suppress("DEPRECATION")
    val installed = pm.getPackageInfo(c.packageName, flags)
    check(archive.packageName == c.packageName) { "এটি এই অ্যাপের আপডেট নয়" }
    @Suppress("DEPRECATION")
    val archiveVersion = if (Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
    @Suppress("DEPRECATION")
    val currentVersion = if (Build.VERSION.SDK_INT >= 28) installed.longVersionCode else installed.versionCode.toLong()
    check(archiveVersion == version && archiveVersion > currentVersion) { "নতুন ভার্সনটি যাচাই হয়নি" }
    @Suppress("DEPRECATION")
    val signatures = if (Build.VERSION.SDK_INT >= 28) archive.signingInfo?.apkContentsSigners else archive.signatures
    @Suppress("DEPRECATION")
    val trusted = if (Build.VERSION.SDK_INT >= 28) signatures?.all {
      pm.hasSigningCertificate(c.packageName, it.toByteArray(), PackageManager.CERT_INPUT_RAW_X509)
    } == true else signatures?.map { it.toCharsString() }?.toSet() == installed.signatures?.map { it.toCharsString() }?.toSet()
    check(!signatures.isNullOrEmpty() && trusted) { "অ্যাপের স্বাক্ষর মেলেনি" }
    if (!pm.canRequestPackageInstalls()) return "permission_required"
    val uri = FileProvider.getUriForFile(c, "${c.packageName}.opurnota.updates", apk)
    c.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
    // Retain only the verified update being installed, not old APKs.
    dir.listFiles()?.filter { it != apk }?.forEach { it.delete() }
    return "installer_opened"
  }
}
