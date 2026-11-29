import { initialMobileRouteState } from './src/lib/navigation-state.ts';
import { DeviceSetupScreen } from './src/features/setup/components/DeviceSetupScreen.tsx';

const App = () => {
  switch (initialMobileRouteState.route) {
    case 'deviceSetup':
      return <DeviceSetupScreen />;
  }
};

export default App;
