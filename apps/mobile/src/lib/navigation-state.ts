export type MobileRouteState = Readonly<{
  route: 'deviceSetup';
}>;

export const initialMobileRouteState: MobileRouteState = Object.freeze({ route: 'deviceSetup' });
