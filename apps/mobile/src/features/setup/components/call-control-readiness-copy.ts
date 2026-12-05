import type { MessageKey } from '@djaveb/i18n';

import type { NativeCallControlBlockingReason, NativeCallControlReadiness } from '../../../../modules/djaveb-bridge';

const callControlBlockReasonCopy = {
  debug_test_only: 'call_control_reason_debug_test_only',
  dialer_role_unavailable: 'call_control_reason_dialer_role_unavailable',
  dialer_role_required: 'call_control_reason_dialer_role_required',
  call_permission_required: 'call_control_reason_call_permission_required',
  approved_sim_required: 'call_control_reason_approved_sim_required',
  approved_carrier_required: 'call_control_reason_approved_carrier_required',
  selected_sim_unavailable: 'call_control_reason_selected_sim_unavailable',
  selected_sim_no_match: 'call_control_reason_selected_sim_no_match',
  selected_sim_ambiguous: 'call_control_reason_selected_sim_ambiguous',
  selected_sim_not_checkable: 'call_control_reason_selected_sim_not_checkable',
  selected_sim_permission_denied: 'call_control_reason_selected_sim_permission_denied',
  call_already_active: 'call_control_reason_call_already_active',
  call_state_permission_denied: 'call_control_reason_call_state_permission_denied',
  call_state_not_checkable: 'call_control_reason_call_state_not_checkable',
  one_shot_attempt_already_used: 'call_control_reason_one_shot_attempt_already_used',
  in_call_service_declaration_invalid: 'call_control_reason_in_call_service_declaration_invalid',
  notifications_permission_required: 'call_control_reason_notifications_permission_required',
  full_screen_call_ui_unavailable: 'call_control_reason_full_screen_call_ui_unavailable',
  call_preflight_failed: 'call_control_reason_call_preflight_failed',
} as const satisfies Record<Exclude<NativeCallControlBlockingReason, 'ready'>, MessageKey>;

export const callControlReadinessCopyKey = (reason: NativeCallControlBlockingReason): MessageKey =>
  reason === 'ready' ? 's02CallControlReady' : callControlBlockReasonCopy[reason];

const callAttemptStateCopy = {
  unused: 's02CallAttemptUnused',
  prepared: 's02CallAttemptPrepared',
  dispatching: 's02CallAttemptDispatching',
  active: 's02CallAttemptActive',
  terminating: 's02CallAttemptTerminating',
  ended_confirmed: 's02CallAttemptEnded',
  failed_confirmed: 's02CallAttemptFailed',
  quarantined: 's02CallAttemptQuarantined',
} as const satisfies Record<NativeCallControlReadiness['attemptState'], MessageKey>;

export const callAttemptStateCopyKey = (state: NativeCallControlReadiness['attemptState']): MessageKey =>
  callAttemptStateCopy[state];
