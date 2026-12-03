import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractItems,
  pickBoolean,
  pickNumber,
  pickString,
} from '../../helpers/api-client.ts';

describe('api-client schema adapters', () => {
  it('adapts both camelCase and snake_case backend payloads cleanly', () => {
    const camel = {
      riskScore: 0.87,
      isSynthetic: true,
      caseNumber: 'CASE-2026-001',
    };
    const snake = {
      risk_score: '0.87',
      is_synthetic: false,
      case_number: 'CASE-2026-002',
    };

    assert.equal(pickNumber(camel, 'riskScore', 'risk_score'), 0.87);
    assert.equal(pickNumber(snake, 'riskScore', 'risk_score'), 0.87);
    assert.equal(pickBoolean(camel, 'isSynthetic', 'is_synthetic'), true);
    assert.equal(pickBoolean(snake, 'isSynthetic', 'is_synthetic'), false);
    assert.equal(pickString(camel, 'caseNumber', 'case_number'), 'CASE-2026-001');
    assert.equal(pickString(snake, 'caseNumber', 'case_number'), 'CASE-2026-002');
  });

  it('extracts paginated arrays across Spring Page and FastAPI envelopes', () => {
    assert.equal(extractItems([{ id: 1 }, { id: 2 }]).length, 2);
    assert.equal(extractItems({ content: [{ id: 1 }] }).length, 1);
    assert.equal(extractItems({ items: [{ id: 1 }, { id: 2 }] }).length, 2);
    assert.equal(extractItems({ data: [{ id: 1 }] }).length, 1);
    assert.equal(extractItems({ empty: true }).length, 0);
  });
});
