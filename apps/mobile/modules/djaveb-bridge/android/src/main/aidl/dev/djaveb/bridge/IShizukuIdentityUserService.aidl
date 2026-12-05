package dev.djaveb.bridge;

import android.os.Bundle;

interface IShizukuIdentityUserService {
  int getUserServiceUid() = 1;
  Bundle getReadOnlyCapabilitySnapshot(int selectedSimSlot) = 2;
  void destroy() = 16777114;
}
