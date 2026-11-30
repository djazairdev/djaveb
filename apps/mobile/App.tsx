import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View, useColorScheme } from 'react-native';

import { DeviceSetupScreen } from './src/features/setup/components/DeviceSetupScreen.tsx';
import { TemplateCatalogScreen } from './src/features/catalog/components/TemplateCatalogScreen.tsx';
import { TemplateInputScreen } from './src/features/catalog/components/TemplateInputScreen.tsx';
import { TemplateUnavailableScreen } from './src/features/catalog/components/TemplateUnavailableScreen.tsx';
import { WelcomeScreen } from './src/features/onboarding/components/WelcomeScreen.tsx';
import { backToDeviceSetup, backToTemplateCatalog, continueToDeviceSetup, continueToTemplateCatalog, continueToTemplateUnavailable, initialMobileRouteState, openOrderTemplateInput } from './src/lib/navigation-state.ts';
import { initializeMobileStartup, recordMobileOnboardingStarted } from './src/lib/analytics.ts';
import { createWelcomeEntryRecorder } from './src/lib/mobile-onboarding.ts';
import { useMobileLocale } from './src/lib/use-mobile-locale.ts';

const App = () => {
  const localeState = useMobileLocale();
  const [routeState, setRouteState] = useState(initialMobileRouteState);
  const startupInitialized = useRef(false);
  const recordWelcomeEntry = useRef(createWelcomeEntryRecorder(recordMobileOnboardingStarted)).current;
  const isDark = useColorScheme() !== 'light';
  const statusBar = (
    <StatusBar
      barStyle={isDark ? 'light-content' : 'dark-content'}
    />
  );

  useEffect(() => {
    if (localeState.state.status !== 'ready' || startupInitialized.current) return;
    startupInitialized.current = true;
    void initializeMobileStartup(localeState.state.locale);
  }, [localeState.state]);

  useEffect(() => {
    if (localeState.state.status !== 'ready' || routeState.route !== 'welcome') return;
    void recordWelcomeEntry(localeState.state.locale);
  }, [localeState.state, recordWelcomeEntry, routeState.route]);

  if (localeState.state.status === 'loading') {
    return (
      <>
        {statusBar}
        <View style={[styles.loading, { backgroundColor: isDark ? '#0B0D10' : '#F6F4FA' }]}>
          <ActivityIndicator color="#7C3AED" />
        </View>
      </>
    );
  }

  const locale = localeState.state.locale;
  const localeSaveFailed = localeState.state.saveFailed;
  const isLocaleRecovery = localeState.state.status === 'recovery';

  if (routeState.route === 'welcome') {
    return (
      <>
        {statusBar}
        <WelcomeScreen
          isLocaleRecovery={isLocaleRecovery}
          isSavingLocale={localeState.isSaving}
          locale={locale}
          localeSaveFailed={localeSaveFailed}
          onContinue={() => setRouteState((state) => continueToDeviceSetup(state))}
          onLocaleChange={(nextLocale) => void localeState.selectLocale(nextLocale)}
          onRetryLocaleLoad={() => void localeState.retryLocaleLoad()}
        />
      </>
    );
  }

  if (routeState.route === 'templateCatalog') {
    return (
      <>
        {statusBar}
        <TemplateCatalogScreen
          locale={locale}
          onBackToSetup={() => setRouteState((state) => backToDeviceSetup(state))}
          onOpenOrderTemplate={(template) => setRouteState((state) => openOrderTemplateInput(state, template))}
        />
      </>
    );
  }

  if (routeState.route === 'templateInput') {
    return (
      <>
        {statusBar}
        <TemplateInputScreen
          key={`${routeState.template.template.id}:${routeState.template.template.version}`}
          locale={locale}
          onBackToCatalog={() => setRouteState((state) => backToTemplateCatalog(state))}
          onReviewAvailability={(isValidationSuccessful) => setRouteState((state) => continueToTemplateUnavailable(
            state,
            isValidationSuccessful,
            state.route === 'templateInput' ? state.template.availability : undefined,
          ))}
          template={routeState.template}
        />
      </>
    );
  }

  if (routeState.route === 'templateUnavailable') {
    return (
      <>
        {statusBar}
        <TemplateUnavailableScreen
          locale={locale}
          onBackToCatalog={() => setRouteState((state) => backToTemplateCatalog(state))}
        />
      </>
    );
  }

  return (
    <>
      {statusBar}
      <DeviceSetupScreen
        changeLocale={localeState.selectLocale}
        locale={locale}
        localeSaveFailed={localeSaveFailed}
        onContinueToCatalog={(checks) => setRouteState((state) => continueToTemplateCatalog(state, checks))}
      />
    </>
  );
};

const styles = StyleSheet.create({
  loading: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
});

export default App;
