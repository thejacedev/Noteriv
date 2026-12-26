package expo.modules.noterivfiletimes

import android.os.Build
import android.system.Os
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.file.Files
import java.nio.file.Paths
import java.nio.file.attribute.BasicFileAttributeView
import java.nio.file.attribute.BasicFileAttributes
import java.nio.file.attribute.FileTime

/**
 * A file's last access time, which expo-file-system does not report, and a
 * way to set a file's times, which it has no call for.
 *
 * Asked for a file's creation time, Android gives its modification time.
 * But the storage apps keep their files in is mounted with `noatime`: a
 * file's access time is set when the file is made, and reading or writing
 * the file does not change it. So it is the nearest thing to when a file
 * was made that an app can read. lib/created-dates.ts takes it for notes
 * the app has not seen before. lib/github-sync.ts sets both times on files
 * it downloads, from their commits.
 */
class FileTimesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NoterivFileTimes")

    /** In milliseconds since 1970; null when the file cannot be read. */
    Function("accessTime") { path: String ->
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          Files.readAttributes(Paths.get(path), BasicFileAttributes::class.java).lastAccessTime().toMillis().toDouble()
        } else {
          Os.stat(path).st_atime * 1000.0
        }
      } catch (e: Exception) {
        null
      }
    }

    /**
     * Set a file's modification and access times, in milliseconds since
     * 1970. A time that is null stays as it is. Before Android 8 only the
     * modification time can be set. False when the file was not changed.
     */
    Function("setTimes") { path: String, modified: Double?, accessed: Double? ->
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          Files.getFileAttributeView(Paths.get(path), BasicFileAttributeView::class.java).setTimes(
            modified?.let { FileTime.fromMillis(it.toLong()) },
            accessed?.let { FileTime.fromMillis(it.toLong()) },
            null,
          )
          true
        } else {
          modified != null && File(path).setLastModified(modified.toLong())
        }
      } catch (e: Exception) {
        false
      }
    }
  }
}
