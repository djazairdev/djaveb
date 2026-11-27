import { useState } from 'react';
import { Button, SafeAreaView, StyleSheet, Text, View } from 'react-native';

import { DjavebBridge } from './modules/djaveb-bridge';

export default function App() {
  const [bridgeResult, setBridgeResult] = useState('Native bridge smoke has not run.');

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <Text style={styles.title}>Djaveb mobile scaffold</Text>
        <Text style={styles.description}>
          Expo development build with a local Kotlin module bridge check.
        </Text>
        <Button
          title="Run Kotlin bridge smoke"
          onPress={() => setBridgeResult(DjavebBridge.ping())}
        />
        <Text accessibilityLiveRegion="polite" style={styles.result}>
          {bridgeResult}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f7f8fa' },
  content: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  title: { color: '#182230', fontSize: 24, fontWeight: '700' },
  description: { color: '#475467', fontSize: 16 },
  result: { color: '#175cd3', fontSize: 16, fontWeight: '600' },
});
