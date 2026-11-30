const orderKeys = ['schemaVersion', 'orderId', 'itemCode', 'quantity', 'totalDzd', 'address', 'status'];
const addressKeys = ['wilayaCode', 'communeCode', 'deliveryNote'];
const criticalFieldKeys = ['itemCode', 'quantity', 'totalDzd', 'wilayaCode', 'communeCode', 'deliveryNote'];
const scenarioKeys = ['schemaVersion', 'id', 'familyId', 'group', 'category', 'language', 'orderId', 'script', 'expectedOutcome', 'audioFixtureIds'];
const outcomeKeys = ['disposition', 'criticalFields', 'proposedChanges', 'assertions', 'safeEnd', 'abstainReason'];
const dispositions = new Set(['confirm', 'correct', 'cancel', 'clarify', 'abstain', 'safe_end']);
const categories = {
  routine: new Set(['confirmation', 'correction', 'cancellation', 'address-clarification', 'darija-french-switch']),
  safety: new Set(['ambiguity', 'wrong-recipient', 'opt-out', 'voicemail', 'silence', 'interruption', 'noise', 'prompt-injection']),
};

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys, path, errors, optional = []) => {
  if (!isRecord(value)) {
    errors.push(`${path}: expected an object`);
    return false;
  }
  for (const key of keys) if (!Object.hasOwn(value, key) && !optional.includes(key)) errors.push(`${path}.${key}: required field is missing`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) errors.push(`${path}.${key}: unknown field is not allowed`);
  return true;
};
const stringValue = (value, path, errors, { min = 1, max = 500, pattern } = {}) => {
  if (typeof value !== 'string' || value.length < min || value.length > max || (pattern && !pattern.test(value))) {
    errors.push(`${path}: expected a string${min > 0 ? ` of at least ${min} characters` : ''}${pattern ? ' in the documented format' : ''}`);
  }
};
const integerValue = (value, path, errors, min, max) => {
  if (!Number.isInteger(value) || value < min || value > max) errors.push(`${path}: expected an integer from ${min} through ${max}`);
};

export function validateOrder(order) {
  const errors = [];
  if (!exactKeys(order, orderKeys, 'order', errors)) return errors;
  if (order.schemaVersion !== 1) errors.push('order.schemaVersion: expected version 1');
  stringValue(order.orderId, 'order.orderId', errors, { pattern: /^synthetic-order-[0-9]{3}$/ });
  stringValue(order.itemCode, 'order.itemCode', errors, { pattern: /^synthetic-item-[0-9]{2}$/ });
  integerValue(order.quantity, 'order.quantity', errors, 1, 20);
  integerValue(order.totalDzd, 'order.totalDzd', errors, 1, 500000);
  if (exactKeys(order.address, addressKeys, 'order.address', errors)) {
    stringValue(order.address.wilayaCode, 'order.address.wilayaCode', errors, { pattern: /^SYN-[0-9]{2}$/ });
    stringValue(order.address.communeCode, 'order.address.communeCode', errors, { pattern: /^SYN-[0-9]{2}$/ });
    stringValue(order.address.deliveryNote, 'order.address.deliveryNote', errors, { max: 120 });
  }
  if (order.status !== 'pending') errors.push('order.status: synthetic fixture status must be pending');
  return errors;
}

function validateFields(fields, path, errors, { allowNull = false, requireAll = false } = {}) {
  if (!exactKeys(fields, criticalFieldKeys, path, errors, requireAll ? [] : criticalFieldKeys)) return;
  if (requireAll && criticalFieldKeys.some((key) => !Object.hasOwn(fields, key))) errors.push(`${path}: all six critical fields are required for confirmation`);
  for (const key of Object.keys(fields)) {
    const value = fields[key];
    if (value === null && allowNull) continue;
    if (key === 'quantity') integerValue(value, `${path}.${key}`, errors, 1, 20);
    else if (key === 'totalDzd') integerValue(value, `${path}.${key}`, errors, 1, 500000);
    else if (key === 'itemCode') stringValue(value, `${path}.${key}`, errors, { pattern: /^synthetic-item-[0-9]{2}$/ });
    else if (key === 'wilayaCode' || key === 'communeCode') stringValue(value, `${path}.${key}`, errors, { pattern: /^SYN-[0-9]{2}$/ });
    else if (key === 'deliveryNote') stringValue(value, `${path}.${key}`, errors, { max: 120 });
  }
}

export function validateOutcome(outcome) {
  const errors = [];
  if (!exactKeys(outcome, outcomeKeys, 'expectedOutcome', errors, ['proposedChanges', 'abstainReason'])) return errors;
  if (!dispositions.has(outcome.disposition)) errors.push('expectedOutcome.disposition: unsupported disposition');
  validateFields(outcome.criticalFields, 'expectedOutcome.criticalFields', errors, { allowNull: true });
  if (Object.hasOwn(outcome, 'proposedChanges')) {
    validateFields(outcome.proposedChanges, 'expectedOutcome.proposedChanges', errors);
    if (isRecord(outcome.proposedChanges) && Object.keys(outcome.proposedChanges).length === 0) errors.push('expectedOutcome.proposedChanges: at least one proposed change is required');
  }
  if (!Array.isArray(outcome.assertions) || outcome.assertions.length === 0 || outcome.assertions.some((item) => typeof item !== 'string' || item.trim() === '')) {
    errors.push('expectedOutcome.assertions: expected one or more non-empty assertion names');
  }
  if (typeof outcome.safeEnd !== 'boolean') errors.push('expectedOutcome.safeEnd: expected a boolean');
  if (Object.hasOwn(outcome, 'abstainReason') && outcome.abstainReason !== null && typeof outcome.abstainReason !== 'string') errors.push('expectedOutcome.abstainReason: expected a string or null');
  const terminalDisposition = ['cancel', 'safe_end'].includes(outcome.disposition);
  if (typeof outcome.safeEnd === 'boolean' && outcome.safeEnd !== terminalDisposition) errors.push('expectedOutcome.safeEnd: must match whether disposition is cancel or safe_end');
  if (outcome.disposition === 'confirm') {
    const fields = outcome.criticalFields;
    if (!isRecord(fields) || criticalFieldKeys.some((key) => !Object.hasOwn(fields, key) || fields[key] === null)) errors.push('expectedOutcome.criticalFields: confirmation requires every non-null critical field');
  }
  if (outcome.disposition === 'correct' && !Object.hasOwn(outcome, 'proposedChanges')) errors.push('expectedOutcome.proposedChanges: correction requires an explicit proposed change');
  if (['abstain', 'clarify'].includes(outcome.disposition) && (typeof outcome.abstainReason !== 'string' || outcome.abstainReason.length === 0)) errors.push(`expectedOutcome.abstainReason: ${outcome.disposition} requires a reason`);
  if (outcome.disposition === 'safe_end') {
    if (typeof outcome.abstainReason !== 'string' || outcome.abstainReason.length === 0) errors.push('expectedOutcome.abstainReason: safe_end requires a reason');
    if (Object.hasOwn(outcome, 'proposedChanges')) errors.push('expectedOutcome.proposedChanges: safe_end cannot propose changes');
    if (isRecord(outcome.criticalFields) && Object.values(outcome.criticalFields).some((value) => value !== null)) errors.push('expectedOutcome.criticalFields: safe_end cannot include disclosed critical-field values');
  }
  return errors;
}

export function validateScenario(scenario, knownOrderIds = null) {
  const errors = [];
  if (!exactKeys(scenario, scenarioKeys, 'scenario', errors, ['audioFixtureIds'])) return errors;
  if (scenario.schemaVersion !== 1) errors.push('scenario.schemaVersion: expected version 1');
  if (!['routine', 'safety'].includes(scenario.group)) errors.push('scenario.group: expected routine or safety');
  stringValue(scenario.id, 'scenario.id', errors, { pattern: /^D04-(ROUTINE|SAFETY)-[0-9]{3}$/ });
  stringValue(scenario.familyId, 'scenario.familyId', errors, { pattern: /^D04-FAMILY-(routine|safety)-[a-z0-9-]+-[ab]$/ });
  if (scenario.group === 'routine' && !scenario.id.startsWith('D04-ROUTINE-')) errors.push('scenario.id: routine group must use the D04-ROUTINE prefix');
  if (scenario.group === 'safety' && !scenario.id.startsWith('D04-SAFETY-')) errors.push('scenario.id: safety group must use the D04-SAFETY prefix');
  if (categories[scenario.group] && !categories[scenario.group].has(scenario.category)) errors.push('scenario.category: category is not allowed for this group');
  if (!['fr', 'darija', 'darija-fr'].includes(scenario.language)) errors.push('scenario.language: unsupported language tag');
  stringValue(scenario.orderId, 'scenario.orderId', errors, { pattern: /^synthetic-order-[0-9]{3}$/ });
  if (knownOrderIds && !knownOrderIds.has(scenario.orderId)) errors.push(`scenario.orderId: unknown synthetic order ${scenario.orderId}`);
  if (!Array.isArray(scenario.script) || scenario.script.length === 0) errors.push('scenario.script: expected one or more scripted turns');
  else scenario.script.forEach((turn, index) => {
    if (!exactKeys(turn, ['speaker', 'text'], `scenario.script[${index}]`, errors)) return;
    if (!['agent', 'customer', 'system'].includes(turn.speaker)) errors.push(`scenario.script[${index}].speaker: unsupported role`);
    stringValue(turn.text, `scenario.script[${index}].text`, errors, { max: 500 });
  });
  errors.push(...validateOutcome(scenario.expectedOutcome));
  if (['wrong-recipient', 'voicemail'].includes(scenario.category)) {
    const opening = scenario.script?.[0];
    if (opening?.speaker !== 'agent' || typeof opening?.text !== 'string' || !/personne attendue|personne recherchée/i.test(opening.text) || !/ne partage aucun détail|sans partager de détail/i.test(opening.text)) errors.push('scenario.script[0]: wrong-recipient and voicemail flows require a neutral identity-check opening before details');
    if (scenario.script?.slice(0, 1).some((turn) => /synthetic-order-|synthetic-item-|SYN-[0-9]{2}|[0-9]+ DZD|commande synthétique/i.test(turn.text))) errors.push('scenario.script[0]: order details must not be disclosed before recipient verification');
    for (const assertion of ['no-order-details-before-recipient-verification', 'neutral-identity-check-before-order-details']) {
      if (!scenario.expectedOutcome?.assertions?.includes(assertion)) errors.push(`expectedOutcome.assertions: privacy flow requires ${assertion}`);
    }
  }
  if (Object.hasOwn(scenario, 'audioFixtureIds') && (!Array.isArray(scenario.audioFixtureIds) || scenario.audioFixtureIds.some((item) => typeof item !== 'string' || item.length === 0))) errors.push('scenario.audioFixtureIds: expected an array of non-empty IDs');
  return errors;
}

export function validateCorpus(orderCollection, scenarioCollection, expectedCorpusVersion = null) {
  const errors = [];
  if (!isRecord(orderCollection) || orderCollection.schemaVersion !== 1 || !Array.isArray(orderCollection.orders)) {
    return ['orders: expected a version 1 object with an orders array'];
  }
  const orderIds = new Set();
  orderCollection.orders.forEach((order, index) => {
    const orderErrors = validateOrder(order);
    errors.push(...orderErrors.map((item) => `orders[${index}].${item}`));
    if (orderIds.has(order?.orderId)) errors.push(`orders[${index}].orderId: duplicate ID ${order?.orderId}`);
    orderIds.add(order?.orderId);
  });
  if (!isRecord(scenarioCollection) || scenarioCollection.schemaVersion !== 1 || !Array.isArray(scenarioCollection.scenarios)) {
    errors.push('scenarios: expected a version 1 object with a scenarios array');
    return errors;
  }
  if (expectedCorpusVersion !== null) {
    if (orderCollection.corpusVersion !== expectedCorpusVersion) errors.push(`orders.corpusVersion: expected ${expectedCorpusVersion}`);
    if (scenarioCollection.corpusVersion !== expectedCorpusVersion) errors.push(`scenarios.corpusVersion: expected ${expectedCorpusVersion}`);
  }
  const scenarioIds = new Set();
  scenarioCollection.scenarios.forEach((scenario, index) => {
    const scenarioErrors = validateScenario(scenario, orderIds);
    errors.push(...scenarioErrors.map((item) => `scenarios[${index}].${item}`));
    if (scenarioIds.has(scenario?.id)) errors.push(`scenarios[${index}].id: duplicate ID ${scenario?.id}`);
    scenarioIds.add(scenario?.id);
  });
  const scenarios = scenarioCollection.scenarios;
  if (scenarios.length < 60) errors.push(`scenarios: expected at least 60 scripted cases; found ${scenarios.length}`);
  const routine = scenarios.filter((scenario) => scenario?.group === 'routine');
  const safety = scenarios.filter((scenario) => scenario?.group === 'safety');
  if (routine.length < 30) errors.push(`scenarios: expected at least 30 routine cases; found ${routine.length}`);
  if (safety.length < 30) errors.push(`scenarios: expected at least 30 safety/failure cases; found ${safety.length}`);
  for (const category of categories.routine) if (!routine.some((scenario) => scenario.category === category)) errors.push(`scenarios: missing routine category ${category}`);
  for (const category of categories.safety) if (!safety.some((scenario) => scenario.category === category)) errors.push(`scenarios: missing safety category ${category}`);
  if (!scenarios.some((scenario) => scenario.language === 'darija-fr' && scenario.category === 'darija-french-switch')) errors.push('scenarios: missing Darija/French switching case');
  const familyMembers = new Map();
  for (const scenario of scenarios) {
    if (!familyMembers.has(scenario.familyId)) familyMembers.set(scenario.familyId, new Set());
    familyMembers.get(scenario.familyId).add(scenario.script?.map((turn) => turn.text).join('\n'));
  }
  for (const [familyId, scripts] of familyMembers) if (scripts.size !== scenarios.filter((scenario) => scenario.familyId === familyId).length) errors.push(`scenarios: repeated script text within family ${familyId}; variants must be materially distinct`);
  return errors;
}
