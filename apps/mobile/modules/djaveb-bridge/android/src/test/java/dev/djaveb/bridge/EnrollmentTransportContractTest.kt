package dev.djaveb.bridge

internal object EnrollmentTransportContractTest {
  @JvmStatic
  fun main(args: Array<String>) {
    run()
  }

  fun run() {
    enrollmentTransportAllowsOnlyItsCanonicalTarget()
    enrollmentAndSocketClientsDoNotFollowRedirects()
  }

  private fun enrollmentTransportAllowsOnlyItsCanonicalTarget() {
    check(ManagedGatewayEnrollmentTransport.isAllowedTarget(ManagedGatewayEnrollmentTransport.TARGET_URL))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("http://staging.ksarjs.com/api/v1/devices/enroll"))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("https://other.example/api/v1/devices/enroll"))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("https://staging.ksarjs.com:443/api/v1/devices/enroll"))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("https://staging.ksarjs.com/api/v1/devices/enroll/"))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("https://staging.ksarjs.com/api/v1/devices/enroll?next=https://other.example"))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("https://staging.ksarjs.com/api/v1/devices/enroll#fragment"))
    check(!ManagedGatewayEnrollmentTransport.isAllowedTarget("https://user@staging.ksarjs.com/api/v1/devices/enroll"))
  }

  private fun enrollmentAndSocketClientsDoNotFollowRedirects() {
    val enrollmentClient = ManagedGatewayEnrollmentTransport.createEnrollmentClient()
    val socketClient = createGatewaySocketClient()
    check(!enrollmentClient.followRedirects)
    check(!enrollmentClient.followSslRedirects)
    check(enrollmentClient.callTimeoutMillis == 5_000)
    check(!socketClient.followRedirects)
    check(!socketClient.followSslRedirects)
  }
}
