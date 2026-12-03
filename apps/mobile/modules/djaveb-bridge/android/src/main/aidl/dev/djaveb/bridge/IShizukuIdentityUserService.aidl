package dev.djaveb.bridge;

import android.os.Bundle;

interface IShizukuIdentityUserService {
  int getUserServiceUid() = 1;
  Bundle getReadOnlyCapabilitySnapshot() = 2;
  void destroy() = 16777114;
}
