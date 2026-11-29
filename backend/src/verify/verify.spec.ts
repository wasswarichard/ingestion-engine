import { StageFailure } from '../pipeline/stage.js';
import { loadFailure } from './verify.js';

describe('loadFailure', () => {
  it('passes on the reason of a stage, which is written to be read', () => {
    expect(
      loadFailure(
        new StageFailure('missing_files', 'The export is incomplete.'),
      ),
    ).toBe('The export is incomplete.');
  });

  it('names the kind of an unexpected error, and does not blame the export', () => {
    const message = loadFailure(new TypeError('SECRET in a statement'));

    expect(message).toBe(
      'The load stopped because of an unexpected error (TypeError). That is a fault in the system, not in the export.',
    );
    expect(message).not.toContain('SECRET');
  });
});
