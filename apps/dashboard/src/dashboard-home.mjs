import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';

const api = async (path, options = {}) => {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...options.headers },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? 'The request could not be completed.');
    error.code = payload?.error?.code;
    error.status = response.status;
    throw error;
  }
  return payload;
};

function Field({ label, name, type = 'text', required = true, ...props }) {
  return h('label', { className: 'field' },
    h('span', null, label),
    h('input', { name, type, required, ...props }),
  );
}

function Panel({ title, children }) {
  return h('section', { className: 'panel', 'aria-labelledby': `${title.toLowerCase().replaceAll(' ', '-')}-title` },
    h('h2', { id: `${title.toLowerCase().replaceAll(' ', '-')}-title` }, title),
    children,
  );
}

export function DashboardHome({ initialSession = null } = {}) {
  const [session, setSession] = useState(initialSession);
  const [orders, setOrders] = useState([]);
  const [ordersView, setOrdersView] = useState('details');
  const [devices, setDevices] = useState(null);
  const [outcomes, setOutcomes] = useState(null);
  const [reviews, setReviews] = useState(null);
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refreshGeneration = useRef(0);

  const refresh = useCallback(async ({ preserveSession = false } = {}) => {
    const generation = ++refreshGeneration.current;
    if (!preserveSession) setSession(null);
    setOrders([]);
    setDevices(null);
    setOutcomes(null);
    setReviews(null);
    try {
      const current = await api('/api/v1/session');
      if (generation !== refreshGeneration.current) return;
      setSession(current);
      if (current.activeOrganizationId) {
        const role = current.organizations?.find((org) => org.id === current.activeOrganizationId)?.role;
        const isOwnerOrManager = role === 'owner' || role === 'operations_manager';
        const canReadDeviceStatus = isOwnerOrManager;
        const canReadOutcomes = isOwnerOrManager || role === 'operator';
        const [orderResult, deviceResult, outcomeResult, reviewResult] = await Promise.all([
          api('/api/v1/orders'),
          canReadDeviceStatus ? api('/api/v1/devices') : Promise.resolve(null),
          canReadOutcomes ? api('/api/v1/outcomes') : Promise.resolve(null),
          canReadOutcomes ? api('/api/v1/reviews') : Promise.resolve(null),
        ]);
        if (generation !== refreshGeneration.current) return;
        setOrders(orderResult.orders);
        setOrdersView(orderResult.view ?? 'details');
        setDevices(deviceResult);
        setOutcomes(outcomeResult);
        setReviews(reviewResult);
      }
    } catch (cause) {
      if (generation !== refreshGeneration.current) return;
      if (cause.status === 401) setSession({ user: null, organizations: [], activeOrganizationId: null });
      else setError(cause.message);
    }
  }, []);

  useEffect(() => { void refresh({ preserveSession: true }); }, [refresh]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError(cause.message ?? 'The request could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const submittedEmail = String(form.get('email') ?? '').trim();
    void run(async () => {
      await api('/api/auth/email-otp/send-verification-otp', {
        method: 'POST', body: JSON.stringify({ email: submittedEmail, type: 'sign-in' }),
      });
      setEmail(submittedEmail);
      setNotice('If sign-in is enabled for this workspace, a code will arrive by email.');
    });
  };

  const verifyCode = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await api('/api/auth/sign-in/email-otp', {
        method: 'POST', body: JSON.stringify({ email, otp: String(form.get('code') ?? '').trim() }),
      });
      window.location.assign('/');
    });
  };

  const createWorkspace = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    void run(async () => {
      const slugBase = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';
      const result = await api('/api/auth/organization/create', {
        method: 'POST', body: JSON.stringify({ name, slug: `${slugBase}-${crypto.randomUUID().slice(0, 8)}` }),
      });
      if (!result?.id) throw new Error('The workspace could not be created.');
      await api('/api/auth/organization/set-active', { method: 'POST', body: JSON.stringify({ organizationId: result.id }) });
      await refresh();
    });
  };

  const createOrder = (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(event.currentTarget);
    const values = {
      reference: String(form.get('reference') ?? '').trim(),
      productName: String(form.get('productName') ?? '').trim(),
      quantity: Number(form.get('quantity')),
      totalMinor: Math.round(Number(form.get('totalDzd')) * 100),
    };
    void run(async () => {
      await api('/api/v1/orders', { method: 'POST', body: JSON.stringify(values) });
      formElement.reset();
      await refresh();
      setNotice('Synthetic order saved. No customer or live order data was used.');
    });
  };

  if (session === null) {
    return h('main', { className: 'shell' }, h('h1', null, 'Djaveb'), h('p', { role: 'status' }, 'Checking your session…'), error && h('p', { role: 'alert' }, error));
  }

  const currentOrg = session.organizations?.find((org) => org.id === session.activeOrganizationId);
  const hasWorkspace = Boolean(currentOrg);
  const workspacePicker = session.organizations?.length
    ? h('ul', null, session.organizations.map((org) => h('li', { key: org.id },
      org.name,
      ' ',
      h('button', {
        type: 'button',
        disabled: busy,
        onClick: () => void run(async () => {
          await api('/api/auth/organization/set-active', {
            method: 'POST',
            body: JSON.stringify({ organizationId: org.id }),
          });
          await refresh();
        }),
      }, 'Open workspace'),
    )))
    : h('form', { onSubmit: createWorkspace },
      Field({ label: 'Workspace name', name: 'name', minLength: 2, maxLength: 80 }),
      h('button', { disabled: busy }, 'Create workspace'),
    );
  return h('main', { className: 'shell' },
    h('header', { className: 'topbar' },
      h('div', null, h('p', { className: 'eyebrow' }, 'Synthetic validation workspace'), h('h1', null, 'Djaveb')),
      session.user && h('div', { className: 'identity' }, h('span', null, session.user.email), h('button', { type: 'button', onClick: () => void run(async () => { await api('/api/auth/sign-out', { method: 'POST', body: JSON.stringify({}) }); window.location.assign('/login'); }), disabled: busy }, 'Sign out')),
    ),
    error && h('p', { className: 'message error', role: 'alert' }, error),
    notice && h('p', { className: 'message', role: 'status' }, notice),
    !session.user && h(Panel, { title: 'Sign in' },
      h('p', null, 'Use an email code. If an approved email sender is not configured, sign-in fails closed.'),
      !email ? h('form', { onSubmit: sendCode }, Field({ label: 'Email address', name: 'email', type: 'email', autoComplete: 'email' }), h('button', { disabled: busy }, 'Send sign-in code'))
        : h('form', { onSubmit: verifyCode }, h('p', null, `Code sent to ${email}`), Field({ label: 'Six-digit code', name: 'code', inputMode: 'numeric', autoComplete: 'one-time-code', minLength: 6, maxLength: 6, pattern: '[0-9]{6}' }), h('button', { disabled: busy }, 'Verify code'), h('button', { type: 'button', className: 'quiet', disabled: busy, onClick: () => setEmail('') }, 'Use another email')),
    ),
    session.user && !hasWorkspace && h(Panel, { title: 'Create workspace' },
      h('p', null, 'A workspace keeps this synthetic order data separate from other merchants.'),
      workspacePicker,
    ),
    session.user && hasWorkspace && h('div', { className: 'workspace' },
      h('p', { className: 'workspace-name' }, `Workspace: ${currentOrg.name} · ${currentOrg.role}`),
      h('p', { className: 'notice' }, 'All orders below are fabricated test data. Do not enter customer or production information.'),
      h('div', { className: 'grid' },
        h(Panel, { title: 'Add synthetic order' }, h('form', { onSubmit: createOrder },
          Field({ label: 'Test reference', name: 'reference', maxLength: 48, autoComplete: 'off' }),
          Field({ label: 'Product name', name: 'productName', maxLength: 120, autoComplete: 'off' }),
          Field({ label: 'Quantity', name: 'quantity', type: 'number', min: 1, max: 99, defaultValue: 1 }),
          Field({ label: 'Total (DZD)', name: 'totalDzd', type: 'number', min: 0, max: 1000000, step: '0.01' }),
          h('button', { disabled: busy || !['owner', 'operations_manager'].includes(currentOrg.role) }, 'Save synthetic order'),
          !['owner', 'operations_manager'].includes(currentOrg.role) && h('p', null, 'Your workspace role has read-only access to orders.'),
        )),
        h(Panel, { title: 'Orders' }, orders.length ? h('div', { className: 'table-wrap' }, h('table', null,
          h('thead', null, h('tr', null, (ordersView === 'masked' ? ['Reference', 'Status'] : ['Reference', 'Product', 'Qty', 'Total', 'State']).map((label) => h('th', { key: label, scope: 'col' }, label)))),
          h('tbody', null, orders.map((order) => ordersView === 'masked'
            ? h('tr', { key: order.id }, h('td', null, order.reference), h('td', null, order.state))
            : h('tr', { key: order.id }, h('td', null, order.reference), h('td', null, order.productName), h('td', null, order.quantity), h('td', null, `${(order.totalMinor / 100).toFixed(2)} ${order.currency}`), h('td', null, order.state)))),
        )) : h('p', null, ordersView === 'assigned' ? 'No orders are assigned to you.' : 'No synthetic orders yet.')),
        (currentOrg.role === 'owner' || currentOrg.role === 'operations_manager') && h(Panel, { title: 'Devices' }, h('p', null, devices?.state === 'not_enrolled' ? 'No device is enrolled in this workspace.' : 'Loading device status…')),
        (currentOrg.role === 'owner' || currentOrg.role === 'operations_manager' || currentOrg.role === 'operator') && h(Panel, { title: 'Outcomes' }, h('p', null, outcomes?.state === 'no_calls_yet' ? 'No calls or outcomes have been recorded.' : 'Loading outcome status…')),
        (currentOrg.role === 'owner' || currentOrg.role === 'operations_manager' || currentOrg.role === 'operator') && h(Panel, { title: 'Reviews' }, h('p', null, reviews?.state === 'no_calls_yet' ? 'There are no review items because no calls have been run.' : 'Loading review status…')),
      ),
    ),
    h('style', null, `:root{font-family:Inter,ui-sans-serif,system-ui,sans-serif;color:#19231f;background:#f5f7f5}*{box-sizing:border-box}body{margin:0}.shell{max-width:1120px;margin:0 auto;padding:32px 24px 64px}.topbar{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #dce4de;padding-bottom:20px;margin-bottom:24px}.topbar h1{margin:0;font-size:2rem}.eyebrow{margin:0 0 4px;color:#516459;text-transform:uppercase;letter-spacing:.08em;font-size:.72rem}.identity{display:flex;align-items:center;gap:12px}.workspace-name{font-weight:650}.notice{padding:12px 14px;border-radius:8px;background:#edf5e9}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-top:20px}.panel{background:white;border:1px solid #dce4de;border-radius:12px;padding:20px}.panel h2{font-size:1.05rem;margin:0 0 16px}.field{display:grid;gap:6px;margin:0 0 14px;font-size:.9rem}.field input{font:inherit;padding:10px;border:1px solid #aab9ae;border-radius:6px;min-height:42px}button{border:0;border-radius:6px;background:#176b49;color:white;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer}button:disabled{opacity:.55;cursor:not-allowed}.quiet{margin-left:8px;background:transparent;color:#176b49}.message{padding:12px;border-radius:7px;background:#e8f3e9}.error{background:#fcebea;color:#8c2521}.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;text-align:left}td,th{padding:9px;border-bottom:1px solid #e2e8e3}th{font-size:.8rem;color:#516459}@media(max-width:640px){.shell{padding:20px 14px}.topbar{align-items:flex-start;gap:12px;flex-direction:column}.identity{width:100%;justify-content:space-between}}`),
  );
}
