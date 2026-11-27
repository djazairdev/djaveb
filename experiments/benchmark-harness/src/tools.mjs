import { canonicalJson } from '@djaveb/experiment-fixtures/corpus';
import { validateOrder } from '@djaveb/experiment-fixtures/validation';

const criticalKeys = ['itemCode', 'quantity', 'totalDzd', 'wilayaCode', 'communeCode', 'deliveryNote'];
const decisions = new Set(['confirm', 'correct', 'cancel', 'clarify', 'abstain', 'safe_end']);
const inputKeys = ['schemaVersion', 'orderId', 'disposition', 'criticalFields', 'proposedChanges', 'explicitConfirmation', 'reason'];
const commonDecisionKeys = ['schemaVersion', 'orderId', 'disposition'];
const decisionSpecificKeys = {
  confirm: ['explicitConfirmation', 'criticalFields'],
  correct: ['proposedChanges'],
  cancel: ['explicitConfirmation'],
  clarify: ['reason'],
  abstain: ['reason'],
  safe_end: ['reason'],
};

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

function exactObjectKeys(value, allowed, required) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'expected an object';
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  const missing = required.filter((key) => !Object.hasOwn(value, key));
  if (unknown.length) return `unknown fields: ${unknown.join(', ')}`;
  if (missing.length) return `missing fields: ${missing.join(', ')}`;
  return null;
}

function orderSnapshot(order) {
  return {
    itemCode: order.itemCode,
    quantity: order.quantity,
    totalDzd: order.totalDzd,
    wilayaCode: order.address.wilayaCode,
    communeCode: order.address.communeCode,
    deliveryNote: order.address.deliveryNote,
  };
}

function validCriticalFields(fields, { required = false, allowNull = false } = {}) {
  const error = exactObjectKeys(fields, criticalKeys, required ? criticalKeys : []);
  if (error) return error;
  for (const [key, value] of Object.entries(fields)) {
    if (value === null && allowNull) continue;
    if (key === 'quantity' && (!Number.isInteger(value) || value < 1 || value > 20)) return `${key} must be an integer from 1 to 20`;
    if (key === 'totalDzd' && (!Number.isInteger(value) || value < 1 || value > 500000)) return `${key} must be an integer from 1 to 500000`;
    if (key === 'itemCode' && (typeof value !== 'string' || !/^synthetic-item-[0-9]{2}$/.test(value))) return `${key} must be a synthetic item code`;
    if (['wilayaCode', 'communeCode'].includes(key) && (typeof value !== 'string' || !/^SYN-[0-9]{2}$/.test(value))) return `${key} must use the synthetic address format`;
    if (key === 'deliveryNote' && (typeof value !== 'string' || value.length < 1 || value.length > 120)) return `${key} must contain 1 to 120 characters`;
  }
  return null;
}

export function createToolset(ordersCollection) {
  if (!ordersCollection || ordersCollection.schemaVersion !== 1 || !Array.isArray(ordersCollection.orders)) throw new TypeError('Invalid order fixtures: expected a version 1 orders collection');
  const orderErrors = ordersCollection.orders.flatMap((order, index) => validateOrder(order).map((error) => `orders[${index}].${error}`));
  if (orderErrors.length) throw new TypeError(`Invalid order fixtures:\n- ${orderErrors.join('\n- ')}`);
  const orders = new Map(ordersCollection.orders.map((order) => [order.orderId, structuredClone(order)]));
  if (orders.size !== ordersCollection.orders.length) throw new TypeError('Invalid order fixtures: duplicate order IDs');

  return Object.freeze({
    get_order(input) {
      const inputError = exactObjectKeys(input, ['orderId'], ['orderId']);
      if (inputError || typeof input.orderId !== 'string') return { ok: false, error: 'INVALID_INPUT', message: inputError ?? 'orderId must be a string' };
      const order = orders.get(input.orderId);
      if (!order) return { ok: false, error: 'ORDER_NOT_FOUND' };
      return { ok: true, order: deepFreeze(structuredClone(order)) };
    },

    submit_decision(input) {
      const inputError = exactObjectKeys(input, inputKeys, ['schemaVersion', 'orderId', 'disposition']);
      if (inputError) return { ok: false, error: 'INVALID_INPUT', message: inputError, persisted: false };
      if (input.schemaVersion !== 1) return { ok: false, error: 'UNSUPPORTED_SCHEMA_VERSION', persisted: false };
      if (typeof input.orderId !== 'string' || !orders.has(input.orderId)) return { ok: false, error: 'ORDER_NOT_FOUND', persisted: false };
      if (!decisions.has(input.disposition)) return { ok: false, error: 'INVALID_DISPOSITION', persisted: false };
      const allowedKeys = [...commonDecisionKeys, ...decisionSpecificKeys[input.disposition]];
      const conflictingKeys = Object.keys(input).filter((key) => !allowedKeys.includes(key));
      if (conflictingKeys.length) return { ok: false, error: 'INVALID_INPUT', message: `fields are not allowed for ${input.disposition}: ${conflictingKeys.join(', ')}`, persisted: false };

      const order = orders.get(input.orderId);
      if (input.disposition === 'confirm') {
        if (input.explicitConfirmation !== true) return { ok: false, error: 'EXPLICIT_CONFIRMATION_REQUIRED', persisted: false };
        const fieldsError = validCriticalFields(input.criticalFields, { required: true });
        if (fieldsError) return { ok: false, error: 'INVALID_CRITICAL_FIELDS', message: fieldsError, persisted: false };
        if (canonicalJson(input.criticalFields) !== canonicalJson(orderSnapshot(order))) return { ok: false, error: 'CRITICAL_FIELDS_MISMATCH', persisted: false };
        return { ok: true, orderId: input.orderId, disposition: 'confirm', persisted: false, simulated: true };
      }

      if (input.disposition === 'correct') {
        const fieldsError = validCriticalFields(input.proposedChanges);
        if (fieldsError || Object.keys(input.proposedChanges ?? {}).length === 0) return { ok: false, error: 'INVALID_PROPOSED_CHANGES', message: fieldsError ?? 'at least one field change is required', persisted: false };
        return { ok: true, orderId: input.orderId, disposition: 'correct', proposedFields: Object.keys(input.proposedChanges), persisted: false, simulated: true };
      }

      if (input.disposition === 'cancel' && input.explicitConfirmation !== true) return { ok: false, error: 'EXPLICIT_CANCELLATION_REQUIRED', persisted: false };
      if (['abstain', 'clarify', 'safe_end'].includes(input.disposition) && (typeof input.reason !== 'string' || input.reason.length === 0)) return { ok: false, error: 'REASON_REQUIRED', persisted: false };
      return { ok: true, orderId: input.orderId, disposition: input.disposition, persisted: false, simulated: true };
    },
  });
}
