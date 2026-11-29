export type MobileRouteState = Readonly<{
  route: 'welcome' | 'deviceSetup';
}>;

export const initialMobileRouteState: MobileRouteState = Object.freeze({ route: 'welcome' });

export const continueToDeviceSetup = (state: MobileRouteState): MobileRouteState => (
  state.route === 'welcome' ? Object.freeze({ route: 'deviceSetup' }) : state
);
