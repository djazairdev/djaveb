import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

describe('public workflow template catalog in the Worker', () => {
  it('serves the four versioned outbound templates with verified unavailable states', async () => {
    const response = await exports.default.fetch(new Request('https://api.example.test/api/v1/workflow-templates'));

    expect(response.status).toBe(200);
    const catalog = await response.json();
    expect(catalog.templates.map(({ template }) => template.id)).toEqual([
      'order-confirmation',
      'appointment-confirmation',
      'delivery-coordination',
      'customer-satisfaction',
    ]);
    expect(catalog.templates.every(({ availability }) => availability.status === 'unavailable')).toBe(true);
    expect(catalog.templates.every(({ availability }) => availability.missingRequirements.includes('workflowExecutors'))).toBe(true);
    expect(catalog.templates.some(({ template }) => template.id === 'ai-receptionist')).toBe(false);
    expect(catalog.trialAllowance).toEqual({ status: 'unavailable', reason: 'quota_source_unavailable' });
    expect(JSON.stringify(catalog.trialAllowance)).not.toMatch(/remainingCalls|remainingQuota/);
  });

  it('does not require an authenticated session to browse the public catalog', async () => {
    const response = await exports.default.fetch(new Request('https://api.example.test/api/v1/workflow-templates'));

    expect(response.status).toBe(200);
  });
});
