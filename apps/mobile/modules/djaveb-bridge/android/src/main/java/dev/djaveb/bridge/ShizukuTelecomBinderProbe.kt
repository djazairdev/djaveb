package dev.djaveb.bridge

import android.content.Context
import android.content.pm.PackageManager
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.Process
import android.telecom.PhoneAccountHandle
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

internal data class ShizukuTelecomBinderPreflight(
  val probeState: String,
  val descriptorState: String,
  val signatureState: String,
  val callState: String,
  val callStateException: String,
  val accountsState: String,
  val accountsQueryException: String,
  val accountCount: Int?,
  val selectedVoiceAccountMatch: String,
  val accountHandles: List<PhoneAccountHandle>?,
) {
  companion object {
    const val ACCOUNT_HANDLES_KEY = "shizukuBinderAccountHandles"
    private const val SHELL_UID = 2000
    private const val SHELL_PACKAGE = "com.android.shell"
    private const val TELECOM_SERVICE = "telecom"
    private const val TELECOM_DESCRIPTOR = "com.android.internal.telecom.ITelecomService"
    private const val NOT_CHECKABLE = "not_checkable"
    private const val AVAILABLE = "available"
    private const val NOT_READABLE = "not_readable"
    private const val NO_EXCEPTION = "none"

    fun notCheckable() = failure("not_checkable", NO_EXCEPTION)

    fun inspect(context: Context): ShizukuTelecomBinderPreflight {
      if (Build.VERSION.SDK_INT != 33) return failure("unsupported", "none")
      if (context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE == 0) {
        return failure("debug_build_required", "none")
      }
      if (Process.myUid() != SHELL_UID) return failure("identity_rejected", "none")
      val shellUid = try {
        context.packageManager.getApplicationInfo(SHELL_PACKAGE, 0).uid
      } catch (exception: PackageManager.NameNotFoundException) {
        return failure("identity_rejected", exception.javaClass.simpleName)
      } catch (exception: RuntimeException) {
        return failure("identity_rejected", exceptionName(exception))
      }
      if (shellUid != SHELL_UID) return failure("identity_rejected", "none")
      val token = Binder.clearCallingIdentity()
      return try {
        if (Binder.getCallingUid() != SHELL_UID) return failure("identity_rejected", "none")
        inspectBinder(context)
      } catch (exception: RuntimeException) {
        failure("query_failed", exceptionName(exception))
      } finally {
        Binder.restoreCallingIdentity(token)
      }
    }

    private fun inspectBinder(context: Context): ShizukuTelecomBinderPreflight {
      val telecomBinder = try {
        telecomBinder()
      } catch (exception: Exception) {
        return failure("service_unavailable", exceptionName(exception))
      } ?: return failure("service_unavailable", "none")
      val descriptor = try {
        telecomBinder.interfaceDescriptor
      } catch (exception: Exception) {
        return failure("query_failed", exceptionName(exception), descriptorState = "not_checkable")
      }
      if (descriptor != TELECOM_DESCRIPTOR) return failure("descriptor_mismatch", "none", descriptorState = "mismatch")
      val api = try {
        bindApi(telecomBinder)
      } catch (exception: Exception) {
        return failure("signature_unavailable", exceptionName(exception), descriptorState = "verified", signatureState = "unavailable")
      }
      val callState = try {
        val isInCall = api.isInCall.invoke(api.service, SHELL_PACKAGE, null) as Boolean
        val telecomCallState = (api.getCallStateUsingPackage.invoke(api.service, SHELL_PACKAGE, null) as Number).toInt()
        ShizukuPreflightState.telecomCallState(isInCall, telecomCallState)
      } catch (exception: Exception) {
        return failure("query_failed", exceptionName(exception), descriptorState = "verified", signatureState = "verified")
      }
      val accounts = callCapableAccounts(api)
      return ShizukuTelecomBinderPreflight(
        probeState = "available",
        descriptorState = "verified",
        signatureState = api.signatureState,
        callState = callState,
        callStateException = NO_EXCEPTION,
        accountsState = accounts.state,
        accountsQueryException = accounts.exception,
        accountCount = accounts.count,
        selectedVoiceAccountMatch = ShizukuTelecomPreflight.NOT_CHECKABLE,
        accountHandles = accounts.handles,
      )
    }

    private fun telecomBinder(): IBinder? = try {
      val serviceManager = Class.forName("android.os.ServiceManager")
      serviceManager.getMethod("getService", String::class.java).invoke(null, TELECOM_SERVICE) as? IBinder
    } catch (exception: Exception) {
      throw exceptionCause(exception)
    }

    private fun bindApi(binder: IBinder): TelecomBinderApi {
      val stubClass = Class.forName("com.android.internal.telecom.ITelecomService\$Stub")
      val interfaceClass = Class.forName("com.android.internal.telecom.ITelecomService")
      val asInterface = stubClass.getMethod("asInterface", IBinder::class.java)
      val service = asInterface.invoke(null, binder) ?: throw IllegalStateException("telecom_interface_missing")
      val isInCall = interfaceClass.getMethod("isInCall", String::class.java, String::class.java)
      val getCallState = interfaceClass.getMethod("getCallStateUsingPackage", String::class.java, String::class.java)
      if (isInCall.returnType != java.lang.Boolean.TYPE) throw NoSuchMethodException("isInCall_signature")
      if (getCallState.returnType != Integer.TYPE) throw NoSuchMethodException("getCallState_signature")
      val accountMethod = runCatching {
        interfaceClass.getMethod(
          "getCallCapablePhoneAccounts",
          java.lang.Boolean.TYPE,
          String::class.java,
          String::class.java,
        )
      }.getOrNull()?.takeIf { method -> method.returnType.name == PARCELED_LIST_SLICE }
      return TelecomBinderApi(service, isInCall, getCallState, accountMethod, "verified")
    }

    private fun callCapableAccounts(api: TelecomBinderApi): AccountPreflight {
      val accountMethod = api.getCallCapablePhoneAccounts
        ?: return AccountPreflight(NOT_CHECKABLE, "NoSuchMethodException", null, null)
      val slice = try {
        accountMethod.invoke(api.service, false, SHELL_PACKAGE, null)
          ?: return accountFailure("binder_invoke", IllegalStateException())
      } catch (exception: Exception) {
        return accountFailure("binder_invoke", exception)
      }
      val accountHandles = try {
        val getList = slice.javaClass.getMethod("getList")
        getList.invoke(slice) as? List<*>
          ?: return accountFailure("parcelled_list_read", ClassCastException())
      } catch (exception: Exception) {
        return accountFailure("parcelled_list_read", exception)
      }
      if (accountHandles.any { account -> account !is PhoneAccountHandle }) {
        return AccountPreflight(NOT_READABLE, "parcelled_list_read_ClassCastException", accountHandles.size, null)
      }
      val handles = accountHandles.filterIsInstance<PhoneAccountHandle>()
      return AccountPreflight(if (handles.isEmpty()) "empty" else AVAILABLE, NO_EXCEPTION, handles.size, handles)
    }

    private fun accountFailure(stage: String, exception: Exception, count: Int? = null) = AccountPreflight(
      NOT_READABLE,
      "${stage}_${exceptionName(exception)}",
      count,
      null,
    )

    private fun failure(
      state: String,
      exception: String,
      descriptorState: String = NOT_CHECKABLE,
      signatureState: String = NOT_CHECKABLE,
    ) = ShizukuTelecomBinderPreflight(
      probeState = state,
      descriptorState = descriptorState,
      signatureState = signatureState,
      callState = NOT_CHECKABLE,
      callStateException = exception,
      accountsState = NOT_CHECKABLE,
      accountsQueryException = NO_EXCEPTION,
      accountCount = null,
      selectedVoiceAccountMatch = ShizukuTelecomPreflight.NOT_CHECKABLE,
      accountHandles = null,
    )

    private fun exceptionName(exception: Throwable): String = exceptionCause(exception).javaClass.simpleName.ifBlank { "Exception" }

    private fun exceptionCause(exception: Throwable): Throwable =
      (exception as? InvocationTargetException)?.targetException ?: exception

    private data class AccountPreflight(
      val state: String,
      val exception: String,
      val count: Int?,
      val handles: List<PhoneAccountHandle>?,
    )

    private data class TelecomBinderApi(
      val service: Any,
      val isInCall: Method,
      val getCallStateUsingPackage: Method,
      val getCallCapablePhoneAccounts: Method?,
      val signatureState: String,
    )

    private const val PARCELED_LIST_SLICE = "android.content.pm.ParceledListSlice"
  }
}
