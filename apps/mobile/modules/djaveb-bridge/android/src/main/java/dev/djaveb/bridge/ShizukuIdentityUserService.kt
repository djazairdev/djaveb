package dev.djaveb.bridge

import android.os.Process
import androidx.annotation.Keep

@Keep
class ShizukuIdentityUserService : IShizukuIdentityUserService.Stub() {
  override fun getUserServiceUid() = Process.myUid()

  override fun destroy() {
    System.exit(0)
  }
}
