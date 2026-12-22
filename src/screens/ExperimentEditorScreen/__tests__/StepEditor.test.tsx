import React from 'react';
import {fireEvent, render} from '../../../../jest/test-utils';

import {StepList, newStep, stepSummary} from '../StepEditor';
import type {Step, StepType} from '../../../services/experiments/types';
import {STEP_INFO} from '../../../services/experiments/types';
import {checkExperiment} from '../../../services/experiments/check';
import en from '../../../locales/en.json';

describe('step editor', () => {
  it('starts every kind of step valid, with a summary', () => {
    // A new message is empty on purpose: the check asks for its text.
    for (const type of (Object.keys(STEP_INFO) as StepType[]).filter(
      x => x !== 'message',
    )) {
      const s = newStep(type);
      expect(stepSummary(s, en.afferent.stepForms)).toBeTruthy();
      const problems = checkExperiment({
        format: 1,
        id: 'x',
        name: 'x',
        textFormat: 'raw',
        seed: 1,
        blocks: {b: []},
        phases: [
          {
            name: 'p',
            trial: [type === 'call' ? ({...s, block: 'b'} as Step) : s],
          },
        ],
      }).filter(p => p.level === 'error');
      expect([type, problems]).toEqual([type, []]);
    }
  });

  it('adds, opens, moves and deletes steps', () => {
    let steps: Step[] = [newStep('message'), newStep('generate')];
    const onChange = (s: Step[]) => {
      steps = s;
      view.rerender(<StepList steps={steps} onChange={onChange} blocks={[]} />);
    };
    const view = render(
      <StepList steps={steps} onChange={onChange} blocks={[]} />,
    );
    expect(view.getByText('Add message')).toBeTruthy();
    expect(view.getByText('Up to 80 tokens → reply')).toBeTruthy();

    fireEvent.press(view.getByText('Add message'));
    fireEvent.press(view.getByLabelText('Move down'));
    expect(steps.map(s => s.type)).toEqual(['generate', 'message']);

    fireEvent.press(view.getByText('Add step'));
    fireEvent.press(view.getByText('If'));
    expect(steps.map(s => s.type)).toEqual(['generate', 'message', 'if']);
    expect(view.getByText('Then')).toBeTruthy();
    expect(view.getByText('Otherwise')).toBeTruthy();

    fireEvent.press(view.getByText('If true'));
    fireEvent.press(view.getByLabelText('Delete'));
    expect(steps.map(s => s.type)).toEqual(['generate', 'message']);
  });
});
