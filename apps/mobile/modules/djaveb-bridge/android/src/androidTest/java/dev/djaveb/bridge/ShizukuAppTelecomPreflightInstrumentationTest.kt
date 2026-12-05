package dev.djaveb.bridge

import android.content.ComponentName
import android.telecom.PhoneAccountHandle
import android.test.InstrumentationTestCase

class ShizukuAppTelecomPreflightInstrumentationTest : InstrumentationTestCase() {
  fun testAccountListsRequireExactHandleSetWithoutAssumingOneTotalAccount() {
    val selectedAccount = PhoneAccountHandle(ComponentName("carrier.one", "VoiceAccount"), "account-one")
    val otherAccount = PhoneAccountHandle(ComponentName("carrier.two", "VoiceAccount"), "account-two")

    assertTrue(ShizukuAppTelecomPreflight.accountListsMatch(listOf(selectedAccount, otherAccount), listOf(otherAccount, selectedAccount)))
    assertFalse(ShizukuAppTelecomPreflight.accountListsMatch(listOf(selectedAccount, otherAccount), listOf(selectedAccount)))
    assertFalse(ShizukuAppTelecomPreflight.accountListsMatch(listOf(selectedAccount, selectedAccount), listOf(selectedAccount)))
  }
}
