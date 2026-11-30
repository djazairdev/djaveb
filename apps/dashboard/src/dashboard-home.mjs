import { createElement as h, useEffect, useRef, useState } from 'react';
import { formatDateTime, formatMoney, getDirection, resolveLocale, translate } from '@djaveb/i18n';
import {
  useCreateOrder,
  useCreateWorkspace,
  useDashboardDevices,
  useDashboardOrders,
  useDashboardOutcomes,
  useDashboardReviews,
  useDashboardSession,
  useSendSignInCode,
  useSetActiveWorkspace,
  useSignOut,
  useTurnstileConfig,
  useVerifySignInCode,
} from './features/dashboard/hooks.ts';
import { dashboardStyles } from './dashboard-styles.mjs';
import { loadTurnstile, moneyFromMajorText } from './dashboard-runtime.mjs';

const readCookie = (name) => document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
const persistLocale = (locale) => {
  localStorage.setItem('djaveb.locale', locale);
  const secureCookie = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `djaveb.locale=${encodeURIComponent(locale)}; Path=/; Max-Age=31536000; SameSite=Lax${secureCookie}`;
};
const savedLocale = () => localStorage.getItem('djaveb.locale') ?? readCookie('djaveb.locale');

const Field = ({ label, name, type = 'text', required = true, ...props }) => h('label', { className: 'field' },
  h('span', null, label), h('input', { name, type, required, ...props }));

const Panel = ({ title, children }) => h('section', { className: 'panel', 'aria-labelledby': `${title.toLowerCase().replaceAll(' ', '-')}-title` },
  h('h2', { id: `${title.toLowerCase().replaceAll(' ', '-')}-title` }, title), children);

export function DashboardHome({ initialSession, initialLocale = 'ar' } = {}) {
  const [locale, setLocale] = useState(initialLocale);
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileError, setTurnstileError] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const turnstileContainer = useRef(null);
  const turnstileWidget = useRef(null);
  const t = (key, values) => translate(locale, key, values);
  const sessionQuery = useDashboardSession(initialSession);
  const session = sessionQuery.data;
  const currentOrg = session?.organizations?.find((org) => org.id === session.activeOrganizationId);
  const organizationId = currentOrg?.id ?? null;
  const canReadDeviceStatus = currentOrg?.role === 'owner' || currentOrg?.role === 'operations_manager';
  const canReadActivity = canReadDeviceStatus || currentOrg?.role === 'operator';
  const ordersQuery = useDashboardOrders(organizationId, Boolean(session?.user));
  const devicesQuery = useDashboardDevices(organizationId, Boolean(session?.user) && canReadDeviceStatus);
  const outcomesQuery = useDashboardOutcomes(organizationId, Boolean(session?.user) && canReadActivity);
  const reviewsQuery = useDashboardReviews(organizationId, Boolean(session?.user) && canReadActivity);
  const turnstileQuery = useTurnstileConfig(session?.user === null);
  const sendCodeMutation = useSendSignInCode();
  const verifyCodeMutation = useVerifySignInCode();
  const createWorkspaceMutation = useCreateWorkspace();
  const setActiveWorkspaceMutation = useSetActiveWorkspace();
  const signOutMutation = useSignOut();
  const createOrderMutation = useCreateOrder(organizationId);
  const orders = ordersQuery.data?.orders ?? [];
  const ordersView = ordersQuery.data?.view ?? 'details';
  const devices = devicesQuery.data;
  const outcomes = outcomesQuery.data;
  const reviews = reviewsQuery.data;
  const siteKey = turnstileQuery.data?.siteKey ?? '';
  const isTurnstileError = turnstileError || turnstileQuery.isError || (Boolean(turnstileQuery.data) && !siteKey);

  useEffect(() => {
    const marketDefault = readCookie('djaveb.market-default') ?? 'ar';
    const stored = savedLocale();
    const selectedLocale = resolveLocale(stored, marketDefault);
    setLocale(selectedLocale);
    document.documentElement.lang = selectedLocale;
    document.documentElement.dir = getDirection(selectedLocale);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = getDirection(locale);
  }, [locale]);

  useEffect(() => {
    const container = turnstileContainer.current;
    if (!container || !siteKey || email || session?.user) return;
    let active = true;
    void loadTurnstile().then((turnstile) => {
      if (!active || !turnstileContainer.current) return;
      turnstileWidget.current = turnstile.render(turnstileContainer.current, {
        sitekey: siteKey,
        action: 'email_sign_in',
        callback: (token) => { setTurnstileToken(token); setTurnstileError(false); },
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => { setTurnstileToken(''); setTurnstileError(true); },
      });
    }).catch(() => {
      if (active) setTurnstileError(true);
    });
    return () => {
      active = false;
      if (turnstileWidget.current && window.turnstile) window.turnstile.remove(turnstileWidget.current);
      turnstileWidget.current = null;
    };
  }, [siteKey, email, session?.user]);

  const run = async (action) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch { setError(t('requestFailed')); }
    finally { setBusy(false); }
  };

  const sendCode = (event) => {
    event.preventDefault();
    const submittedEmail = String(new FormData(event.currentTarget).get('email') ?? '').trim();
    if (!siteKey || !turnstileToken) { setTurnstileError(true); return; }
    const submittedToken = turnstileToken;
    setTurnstileToken('');
    void run(async () => {
      try {
        await sendCodeMutation.mutateAsync({ email: submittedEmail, token: submittedToken });
        setEmail(submittedEmail);
        setNotice(t('codeDeliveryNotice'));
      } finally {
        if (turnstileWidget.current && window.turnstile) window.turnstile.reset(turnstileWidget.current);
      }
    });
  };

  const verifyCode = (event) => {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    void run(async () => {
      await verifyCodeMutation.mutateAsync({ email, code });
      window.location.assign('/');
    });
  };

  const createWorkspace = (event) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    void run(async () => {
      const slugBase = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
      const result = await createWorkspaceMutation.mutateAsync({ name, slug: `${slugBase}-${crypto.randomUUID().slice(0, 8)}` });
      if (!result?.id) throw new Error(t('createWorkspaceFailed'));
      await setActiveWorkspaceMutation.mutateAsync(result.id);
    });
  };

  const createOrder = (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = new FormData(formElement);
    let total;
    try { total = moneyFromMajorText(String(values.get('totalDzd') ?? ''), 'DZD'); }
    catch { setError(t('invalidAmount')); return; }
    const order = {
      reference: String(values.get('reference') ?? '').trim(),
      productName: String(values.get('productName') ?? '').trim(),
      quantity: Number(values.get('quantity')),
      total,
    };
    void run(async () => {
      await createOrderMutation.mutateAsync(order);
      formElement.reset(); setNotice(t('orderSavedNotice'));
    });
  };

  const switchWorkspace = (organizationId) => void run(async () => {
    await setActiveWorkspaceMutation.mutateAsync(organizationId);
  });
  const switchLocale = (event) => {
    const selected = resolveLocale(event.currentTarget.value, 'ar');
    persistLocale(selected); setLocale(selected);
  };

  if (session === undefined) return h('main', { className: 'shell', lang: locale, dir: getDirection(locale) },
    h('h1', null, t('appName')), h('p', { role: 'status' }, t('checkingSession')), h('p', { role: 'alert' }, sessionQuery.isError ? t('requestFailed') : error));

  const canManageOrders = currentOrg?.role === 'owner' || currentOrg?.role === 'operations_manager';
  const workspaces = session.organizations?.length
    ? h('ul', null, session.organizations.map((org) => h('li', { key: org.id }, org.name, ' ', h('button', { type: 'button', disabled: busy, onClick: () => switchWorkspace(org.id) }, t('openWorkspace')))))
    : h('form', { onSubmit: createWorkspace }, Field({ label: t('workspaceName'), name: 'name', minLength: 2, maxLength: 80 }), h('button', { disabled: busy }, t('createWorkspace')));

  return h('main', { className: 'shell', lang: locale, dir: getDirection(locale) },
    h('header', { className: 'topbar' },
      h('div', null, h('p', { className: 'eyebrow' }, t('validationWorkspace')), h('h1', null, t('appName'))),
      h('div', { className: 'identity' },
        h('label', null, t('language'), ' ', h('select', { value: locale, onChange: switchLocale, 'aria-label': t('language') },
          h('option', { value: 'ar' }, t('languageArabic')), h('option', { value: 'fr' }, t('languageFrench')), h('option', { value: 'en' }, t('languageEnglish')))),
        session.user && h('span', null, session.user.email),
        session.user && h('button', { type: 'button', onClick: () => void run(async () => { await signOutMutation.mutateAsync(); window.location.assign('/login'); }), disabled: busy }, t('signOut')),
      ),
    ),
    error && h('p', { className: 'message error', role: 'alert' }, error),
    notice && h('p', { className: 'message', role: 'status' }, notice),
    !session.user && h(Panel, { title: t('signIn') },
      h('p', null, t('emailSignInUnavailable')),
      !email ? h('form', { onSubmit: sendCode },
        Field({ label: t('emailAddress'), name: 'email', type: 'email', autoComplete: 'email' }),
        h('div', { ref: turnstileContainer, className: 'turnstile-widget' }),
        isTurnstileError && h('p', { role: 'alert' }, t('turnstileUnavailable')),
        h('button', { disabled: busy || !siteKey || !turnstileToken }, t('sendSignInCode')),
      ) : h('form', { onSubmit: verifyCode },
        h('p', null, t('codeSentTo', { email })),
        Field({ label: t('sixDigitCode'), name: 'code', inputMode: 'numeric', autoComplete: 'one-time-code', minLength: 6, maxLength: 6, pattern: '[0-9]{6}' }),
        h('button', { disabled: busy }, t('verifyCode')),
        h('button', { type: 'button', className: 'quiet', disabled: busy, onClick: () => setEmail('') }, t('useAnotherEmail')),
      ),
    ),
    session.user && !currentOrg && h(Panel, { title: t('createWorkspace') }, h('p', null, t('workspacePrivacyNotice')), workspaces),
    session.user && currentOrg && h('div', { className: 'workspace' },
      h('p', { className: 'workspace-name' }, t('workspaceLabel', { name: currentOrg.name, role: currentOrg.role })),
      h('p', { className: 'notice' }, t('syntheticNotice')),
      h('div', { className: 'grid' },
        h(Panel, { title: t('addSyntheticOrder') }, h('form', { onSubmit: createOrder },
          Field({ label: t('testReference'), name: 'reference', maxLength: 48, autoComplete: 'off' }),
          Field({ label: t('productName'), name: 'productName', maxLength: 120, autoComplete: 'off' }),
          Field({ label: t('quantity'), name: 'quantity', type: 'number', min: 1, max: 99, defaultValue: 1 }),
          Field({ label: t('totalDzd'), name: 'totalDzd', type: 'number', min: 0, max: 1000000, step: '0.01' }),
          h('button', { disabled: busy || !canManageOrders }, t('saveOrder')),
          !canManageOrders && h('p', null, t('roleReadOnly')),
        )),
        h(Panel, { title: t('orders') }, orders.length ? h('div', { className: 'table-wrap' }, h('table', null,
          h('thead', null, h('tr', null, (ordersView === 'masked' ? [t('reference'), t('status')] : [t('reference'), t('product'), t('quantity'), t('total'), t('state'), t('date')]).map((label) => h('th', { key: label, scope: 'col' }, label)))),
          h('tbody', null, orders.map((order) => ordersView === 'masked'
            ? h('tr', { key: order.id }, h('td', null, order.reference), h('td', null, order.state))
            : h('tr', { key: order.id }, h('td', null, order.reference), h('td', null, order.productName), h('td', null, order.quantity), h('td', null, formatMoney(order.total.amount_minor, order.total.currency, locale)), h('td', null, order.state), h('td', null, formatDateTime(order.createdAt, locale, 'Africa/Algiers'))))),
        )) : h('p', null, ordersView === 'assigned' ? t('noAssignedOrders') : t('noSyntheticOrders'))),
        (currentOrg.role === 'owner' || currentOrg.role === 'operations_manager') && h(Panel, { title: t('devices') }, h('p', null, devices?.state === 'not_enrolled' ? t('deviceNotEnrolled') : t('loadingDeviceStatus'))),
        (currentOrg.role === 'owner' || currentOrg.role === 'operations_manager' || currentOrg.role === 'operator') && h(Panel, { title: t('outcomes') }, h('p', null, outcomes?.state === 'no_calls_yet' ? t('noCalls') : t('loadingActivityStatus'))),
        (currentOrg.role === 'owner' || currentOrg.role === 'operations_manager' || currentOrg.role === 'operator') && h(Panel, { title: t('reviews') }, h('p', null, reviews?.state === 'no_calls_yet' ? t('noReviewItems') : t('loadingActivityStatus'))),
      ),
    ),
    h('style', null, dashboardStyles),
  );
}
