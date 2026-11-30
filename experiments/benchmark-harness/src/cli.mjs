import { resolve } from 'node:path';
import { runFixtureSmoke } from './runner.mjs';

const args = new Set(process.argv.slice(2));
const splitArgument = process.argv.slice(2).find((argument) => argument.startsWith('--split='));
const split = splitArgument ? splitArgument.slice('--split='.length) : 'development';
const allowHoldout = args.has('--allow-holdout');
const invalidSplitFlags = !['development', 'holdout'].includes(split)
  || (split === 'holdout' && !allowHoldout)
  || (split === 'development' && allowHoldout);
if (!args.has('--smoke')) {
  process.stderr.write('Usage: node experiments/benchmark-harness/src/cli.mjs --smoke [--incomplete]\n');
  process.exitCode = 2;
} else if (invalidSplitFlags) {
  process.stderr.write('Invalid split flags: holdout requires --split=holdout --allow-holdout; development must not use --allow-holdout.\n');
  process.exitCode = 2;
} else {
  try {
    const incomplete = args.has('--incomplete');
    const result = await runFixtureSmoke({
      split,
      limit: incomplete ? 3 : null,
      outputDirectory: resolve('experiments/benchmark-harness/run-artifacts', `${incomplete ? 'incomplete-smoke' : 'smoke'}-${split}`),
    });
    process.stdout.write(`${incomplete ? 'Incomplete' : 'Complete'} local synthetic fixture smoke wrote ${result.metrics.length} redacted rows. This is not an agent quality benchmark.\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
