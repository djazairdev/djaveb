import {
  evaluateCallAck,
  evaluateCallLifecycle,
  evaluateReconnectCommand,
  isCallCleanupEvidence,
  isCallQuarantineEvidence,
  type CallAck,
  type CallAckOutcome,
  type CallDeviceState,
  type CallLifecycle,
  type CallReportDecision,
  type RecordedCallCommand,
} from '@djaveb/domain/device-control';

export interface StoredCallCommand {
  commandId: string;
  runId: string;
  command: 'dial' | 'end';
  leaseId: string;
  leaseGeneration: number;
  sessionGeneration: number;
  expiresAt: number;
  state: CallDeviceState;
  lastTransition: { fromState: CallDeviceState; toState: CallDeviceState } | null;
  history: { fromState: CallDeviceState; toState: CallDeviceState }[];
  outcome: CallAckOutcome | null;
  observedState: CallDeviceState | null;
  rejected: boolean;
  terminal: boolean;
  unknown: boolean;
  updatedAt: number;
}

interface CallQuarantineRecord {
  commandIds: string[];
  updatedAt: number;
}

const callCommandPrefix = 'call-command:';
const callQuarantineKey = 'call-quarantine';

/** Command records are keyed by commandId; identifiers cannot contain the separator. */
export const callCommandKey = (commandId: string): string => `${callCommandPrefix}${commandId}`;

const toRecorded = (stored: StoredCallCommand): RecordedCallCommand => ({
  commandId: stored.commandId,
  runId: stored.runId,
  leaseId: stored.leaseId,
  leaseGeneration: stored.leaseGeneration,
  state: stored.state,
  lastTransition: stored.lastTransition,
  history: stored.history,
  outcome: stored.outcome,
  observedState: stored.observedState,
  rejected: stored.rejected,
  terminal: stored.terminal,
});

const readStoredCommand = async (
  transaction: DurableObjectTransaction,
  commandId: string,
): Promise<StoredCallCommand | null> => {
  const stored = await transaction.get<StoredCallCommand>(callCommandKey(commandId));
  return stored === undefined || stored.commandId !== commandId ? null : stored;
};

const addQuarantine = async (
  transaction: DurableObjectTransaction,
  commandId: string,
  now: number,
): Promise<void> => {
  const record = await transaction.get<CallQuarantineRecord>(callQuarantineKey) ?? { commandIds: [], updatedAt: now };
  if (!record.commandIds.includes(commandId)) record.commandIds.push(commandId);
  await transaction.put(callQuarantineKey, { commandIds: record.commandIds, updatedAt: now });
};

const clearQuarantine = async (
  transaction: DurableObjectTransaction,
  commandId: string,
  now: number,
): Promise<void> => {
  const record = await transaction.get<CallQuarantineRecord>(callQuarantineKey);
  if (record === undefined) return;
  await transaction.put(callQuarantineKey, {
    commandIds: record.commandIds.filter((id) => id !== commandId),
    updatedAt: now,
  });
};

/** Uncertainty is sticky once set; only positive no-action evidence or confirmed cleanup resolves it. */
const unknownAfterAck = (stored: StoredCallCommand, outcome: CallAckOutcome): boolean => {
  if (stored.terminal) return stored.unknown;
  if (outcome === 'rejected_before_action') return false;
  return stored.unknown || outcome === 'ambiguous';
};

/** Server-side quarantine routing block; set on unconfirmed or unknown outcomes, never auto-cleared. */
export const isCallDeviceQuarantined = async (storage: DurableObjectStorage): Promise<boolean> => {
  const record = await storage.get<CallQuarantineRecord>(callQuarantineKey);
  return record !== undefined && record.commandIds.length > 0;
};

/** Records a device ack; ambiguity quarantines routing while the reservation stays retained. */
export const recordCallAck = async (
  transaction: DurableObjectTransaction,
  currentSessionGeneration: number,
  ack: CallAck,
  now: number,
): Promise<CallReportDecision> => {
  const stored = await readStoredCommand(transaction, ack.commandId);
  const decision = evaluateCallAck({
    command: stored === null ? null : toRecorded(stored),
    runId: ack.runId,
    leaseId: ack.leaseId,
    leaseGeneration: ack.leaseGeneration,
    sessionGeneration: ack.sessionGeneration,
    currentSessionGeneration,
    outcome: ack.outcome,
    observedState: ack.observedState,
  });
  if (!decision.recorded || stored === null) return decision;
  if (stored.outcome !== null) return decision;
  const rejectedBeforeAction = ack.outcome === 'rejected_before_action';
  const updated: StoredCallCommand = {
    ...stored,
    outcome: ack.outcome,
    observedState: ack.observedState,
    rejected: stored.rejected || rejectedBeforeAction,
    terminal: stored.terminal || rejectedBeforeAction,
    unknown: unknownAfterAck(stored, ack.outcome),
    updatedAt: now,
  };
  await transaction.put(callCommandKey(stored.commandId), updated);
  if (rejectedBeforeAction) await clearQuarantine(transaction, stored.commandId, now);
  if (ack.outcome === 'ambiguous' && !stored.terminal) await addQuarantine(transaction, stored.commandId, now);
  return decision;
};

/** Records observed lifecycle; cleanup_confirmed reconciles quarantine, conflicts retain prior state. */
export const recordCallLifecycle = async (
  transaction: DurableObjectTransaction,
  currentSessionGeneration: number,
  report: CallLifecycle,
  now: number,
): Promise<CallReportDecision> => {
  const stored = await readStoredCommand(transaction, report.commandId);
  const decision = evaluateCallLifecycle({
    command: stored === null ? null : toRecorded(stored),
    runId: report.runId,
    leaseId: report.leaseId,
    leaseGeneration: report.leaseGeneration,
    sessionGeneration: report.sessionGeneration,
    currentSessionGeneration,
    fromState: report.fromState,
    toState: report.toState,
  });
  if (!decision.recorded || stored === null) return decision;
  const lastMatches = stored.lastTransition !== null
    && stored.lastTransition.fromState === report.fromState && stored.lastTransition.toState === report.toState;
  const alreadyRecorded = lastMatches || stored.history.some((entry) =>
    entry.fromState === report.fromState && entry.toState === report.toState);
  if (alreadyRecorded) return decision;
  const transition = { fromState: report.fromState, toState: report.toState };
  const resolvesUnknown = report.toState === 'cleanup_confirmed';
  const raisesUnknown = report.toState === 'ambiguous' || report.toState === 'cleanup_unconfirmed';
  const updated: StoredCallCommand = {
    ...stored,
    state: report.toState,
    lastTransition: transition,
    history: [...stored.history, transition],
    terminal: stored.terminal || resolvesUnknown || report.toState === 'quarantined',
    unknown: resolvesUnknown ? false : stored.unknown || raisesUnknown,
    updatedAt: now,
  };
  await transaction.put(callCommandKey(stored.commandId), updated);
  if (isCallCleanupEvidence(report.toState)) await clearQuarantine(transaction, stored.commandId, now);
  if (isCallQuarantineEvidence(report.toState)) await addQuarantine(transaction, stored.commandId, now);
  return decision;
};

/** Reconnect reconciliation retains every record and never resumes a stale command. */
export const reconcileCommandsOnConnect = async (
  transaction: DurableObjectTransaction,
  currentSessionGeneration: number,
  now: number,
): Promise<void> => {
  const commands = await transaction.list<StoredCallCommand>({ prefix: callCommandPrefix });
  for (const stored of commands.values()) {
    if (stored.commandId === undefined) continue;
    const evaluation = evaluateReconnectCommand({
      terminal: stored.terminal,
      rejected: stored.rejected,
      sessionGeneration: stored.sessionGeneration,
      currentSessionGeneration,
    });
    if (evaluation.action !== 'mark_unknown_quarantine') continue;
    await transaction.put(callCommandKey(stored.commandId), { ...stored, unknown: true, updatedAt: now });
    await addQuarantine(transaction, stored.commandId, now);
  }
};

/** Revocation and rotation invalidate the session; in-flight commands become unknown and quarantined. */
export const markCommandsUnknownOnSessionEnd = async (
  transaction: DurableObjectTransaction,
  now: number,
): Promise<void> => {
  const commands = await transaction.list<StoredCallCommand>({ prefix: callCommandPrefix });
  for (const stored of commands.values()) {
    if (stored.commandId === undefined || stored.terminal || stored.rejected) continue;
    await transaction.put(callCommandKey(stored.commandId), { ...stored, unknown: true, updatedAt: now });
    await addQuarantine(transaction, stored.commandId, now);
  }
};
