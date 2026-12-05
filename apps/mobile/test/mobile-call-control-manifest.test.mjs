import assert from 'node:assert/strict';
import { test } from 'node:test';
import withCallControl from '../plugins/withCallControl.cjs';

test('call-control manifest accepts both plain DIAL role queries and tel-number DIAL intents', () => {
  const filters = withCallControl.getDialerIntentFilters();
  assert.equal(filters.length, 2);
  for (const filter of filters) {
    assert.deepEqual(filter.action, [{ $: { 'android:name': 'android.intent.action.DIAL' } }]);
    assert.ok(filter.category.some((category) => category.$['android:name'] === 'android.intent.category.DEFAULT'));
  }
  assert.equal(filters[0].data, undefined);
  assert.ok(filters[1].category.some((category) => category.$['android:name'] === 'android.intent.category.BROWSABLE'));
  assert.deepEqual(filters[1].data, [{ $: { 'android:scheme': 'tel' } }]);
});
