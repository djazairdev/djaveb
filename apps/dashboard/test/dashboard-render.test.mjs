import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DashboardHome } from '../src/dashboard-home.mjs';

test('dashboard home renders the real shell to server HTML', () => {
  const html = renderToStaticMarkup(createElement(DashboardHome));

  assert.match(html, /<main[^>]*>[\s\S]*<h1>Djaveb<\/h1>/);
  assert.match(html, /Checking your session/);
});
