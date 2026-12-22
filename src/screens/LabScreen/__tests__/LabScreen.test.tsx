import React from 'react';
import {fireEvent, render, waitFor} from '../../../../jest/test-utils';

import {LabScreen} from '../LabScreen';

describe('LabScreen', () => {
  it('lists the built-in experiments by family', async () => {
    const {getByText, getByTestId} = render(<LabScreen />, {
      withNavigation: true,
    });
    expect(getByText('From the study')).toBeTruthy();
    expect(getByText('From the chamber')).toBeTruthy();
    expect(getByText('Yours')).toBeTruthy();
    expect(getByTestId('experiment-chamber_relief')).toBeTruthy();
    expect(getByText('Button protocol')).toBeTruthy();
    await waitFor(() => expect(getByTestId('lab-new')).toBeTruthy());
  });

  it('opens an experiment with its settings, preview and a locked original', async () => {
    const {getByTestId, getByText, queryByText} = render(<LabScreen />, {
      withNavigation: true,
    });
    fireEvent.press(getByTestId('experiment-study_ladder'));
    await waitFor(() => expect(getByTestId('run-panel')).toBeTruthy());
    expect(getByText('Copy and edit')).toBeTruthy();
    expect(getByText('Preview')).toBeTruthy();
    expect(getByText('Sentences')).toBeTruthy();
    expect(queryByText('Delete')).toBeNull();
    expect(
      getByText('Load a model to run this. You can still preview and edit it.'),
    ).toBeTruthy();
  });

  it('previews the exact prompts without a model', async () => {
    const {getByTestId, getByText, findByText} = render(<LabScreen />, {
      withNavigation: true,
    });
    fireEvent.press(getByTestId('experiment-chamber_framing'));
    await waitFor(() => expect(getByTestId('run-panel')).toBeTruthy());
    fireEvent.press(getByText('Preview'));
    expect(
      await findByText(/A full run makes about 12 model calls over 12 trials/),
    ).toBeTruthy();
  });
});

describe('LabScreen in other languages', () => {
  const {L10nContext} = require('../../../utils');
  const {l10n} = require('../../../locales');
  const inLanguage = (lang: 'pt' | 'es') =>
    render(
      <L10nContext.Provider value={l10n[lang]}>
        <LabScreen />
      </L10nContext.Provider>,
      {withNavigation: true},
    );

  it.each([
    ['pt', 'From the study'],
    ['es', 'From the study'],
  ] as const)(
    'shows %s text, with the built-in names translated',
    async (lang, english) => {
      const {getByText, queryByText, getByTestId} = inLanguage(lang);
      const s = l10n[lang].afferent;
      expect(queryByText(english)).toBeNull();
      expect(getByText(s.lab.sections.study)).toBeTruthy();
      fireEvent.press(getByTestId('experiment-chamber_relief'));
      await waitFor(() => expect(getByTestId('run-panel')).toBeTruthy());
      expect(getByText(s.experiments.chamber_relief.description)).toBeTruthy();
    },
  );
});
