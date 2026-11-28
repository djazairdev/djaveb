import { registerRootComponent } from 'expo';

import App from './App';
import { initializeMobileStartup } from './src/lib/analytics.ts';

void initializeMobileStartup();
registerRootComponent(App);
