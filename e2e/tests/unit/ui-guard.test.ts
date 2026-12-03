import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findForbiddenUiText } from '../../helpers/ui-guard.ts';

describe('ui-guard helper', () => {
  it('detects placeholder tokens, NaN/undefined artifacts, and criminal-conduct claims', () => {
    assert.equal(findForbiddenUiText('Account risk indicator: 0.72').length, 0);
    assert.ok(findForbiddenUiText('Dashboard KPIs TODO replace').length > 0);
    assert.ok(findForbiddenUiText('Sample Coming Soon').length > 0);
    assert.ok(findForbiddenUiText('Total Volume: NaN').length > 0);
    assert.ok(findForbiddenUiText('User undefined logged in').length > 0);
    assert.ok(
      findForbiddenUiText('This account is guilty of money laundering').length >
        0,
    );
  });

  it('flags bracketed/punctuated undefined and NaN artifacts while allowing normal words', () => {
    for (const bad of [
      '(undefined)',
      '[NaN]',
      'Score: NaN%',
      'Value: undefined;',
      'amount=NaN',
      '$NaN',
    ]) {
      assert.ok(
        findForbiddenUiText(bad).length > 0,
        `Expected violation for ${JSON.stringify(bad)}`,
      );
    }

    for (const ok of [
      'Financial Investigator',
      'System Maintenance Window',
      'Nano-second latency',
    ]) {
      assert.equal(
        findForbiddenUiText(ok).length,
        0,
        `Expected zero violations for ${JSON.stringify(ok)}`,
      );
    }
  });

  it('allows negated compliance disclaimers while flagging unnegated criminal-conduct accusations', () => {
    assert.equal(
      findForbiddenUiText(
        'Synthetic detections are not proof that anyone is guilty of a crime and do not establish criminal conduct proven.',
      ).length,
      0,
    );
    assert.ok(
      findForbiddenUiText('Account X committed fraud yesterday.').length > 0,
    );
    assert.ok(
      findForbiddenUiText(
        'Never imply guilt without review. Customer Y is guilty of laundering.',
      ).length > 0,
    );
  });
});
