/**
 * The summary lines shown under a run: the built-in tests' own summaries for their
 * rows, then the experiment's analysis blocks and hypothesis verdicts.
 */
import {summarise, type LabRow} from '../steering/lab';
import {
  framingSummary,
  reliefSummary,
  sawSummary,
  selfSteerSummary,
} from '../steering/chamber';
import {analyse, transformRows} from './analysis';
import type {Row} from './runner';
import type {Experiment} from './types';

const BUILT_IN: Record<string, (rows: LabRow[]) => string[]> = {
  ladder: rows => summarise('ladder', rows),
  screen: rows => summarise('screen', rows),
  buttons: rows => summarise('buttons', rows),
  saw: sawSummary,
  framing: framingSummary,
  selfsteer: selfSteerSummary,
  relief: reliefSummary,
};

export interface Summary {
  lines: string[];
  verdicts: ReturnType<typeof analyse>['verdicts'];
}

export function summarize(exp: Experiment, rows: Row[]): Summary {
  if (!rows.length) {
    return {lines: [], verdicts: []};
  }
  const shown = transformRows(exp, rows) as unknown as LabRow[];
  const lines: string[] = [];
  const own = exp.summary ? BUILT_IN[exp.summary] : undefined;
  if (own) {
    try {
      lines.push(...own(shown));
    } catch {
      // a copy whose columns changed no longer fits the built-in summary
    }
  }
  const a = analyse(exp, rows);
  return {lines: [...lines, ...a.lines], verdicts: a.verdicts};
}
