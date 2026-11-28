import { initialMobileRouteState } from './src/lib/navigation-state.ts';

const App = () => {
  switch (initialMobileRouteState.route) {
    case 'welcome':
      return null;
  }
};

export default App;
