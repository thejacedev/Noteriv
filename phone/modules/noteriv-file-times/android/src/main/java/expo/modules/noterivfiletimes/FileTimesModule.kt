package expo.modules.noterivfiletimes

import android.os.Build
import android.system.Os
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.file.Files
import java.nio.file.Paths
import java.nio.file.attribute.BasicFileAttributes

/**
 * A file's last access time, which expo-file-system does not report.
 *
 * Asked for a file's creation time, Android gives its modification time.
 * But the storage apps keep their files in is mounted with `noatime`: a
 * file's access time is set when the file is made, and reading or writing
 * the file does not change it. So it is the nearest thing to when a file
 * was made that an app can read. lib/created-dates.ts takes it for notes
 * the app has not seen before.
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
  }
}
