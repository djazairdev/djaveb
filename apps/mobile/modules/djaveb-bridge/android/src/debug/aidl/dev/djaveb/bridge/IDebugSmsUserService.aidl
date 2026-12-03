package dev.djaveb.bridge;

import android.app.PendingIntent;
import android.os.Bundle;

interface IDebugSmsUserService {
  Bundle inspect() = 1;
  Bundle prepare(int subscriptionId, in PendingIntent sentIntent) = 2;
  String sendOneSms(String recipient, int subscriptionId, in PendingIntent sentIntent) = 3;
  void destroy() = 16777114;
}
