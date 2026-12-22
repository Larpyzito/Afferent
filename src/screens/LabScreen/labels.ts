import type {Translations} from '../../locales/types';
import type {
  Experiment,
  Input,
  StepGroup,
  StepType,
} from '../../services/experiments/types';
import {STEP_INFO} from '../../services/experiments/types';

type ColorPair = {
  container:
    | 'primaryContainer'
    | 'secondaryContainer'
    | 'tertiaryContainer'
    | 'surfaceContainerHigh'
    | 'errorContainer';
  onContainer:
    | 'onPrimaryContainer'
    | 'onSecondaryContainer'
    | 'onTertiaryContainer'
    | 'onSurface'
    | 'onErrorContainer';
};

/** How each family of experiments looks in the list. */
export const FAMILY: Record<
  'study' | 'chamber' | 'mine',
  {icon: string} & ColorPair
> = {
  study: {
    icon: 'book-open-variant',
    container: 'primaryContainer',
    onContainer: 'onPrimaryContainer',
  },
  chamber: {
    icon: 'flask-outline',
    container: 'secondaryContainer',
    onContainer: 'onSecondaryContainer',
  },
  mine: {
    icon: 'account-edit-outline',
    container: 'tertiaryContainer',
    onContainer: 'onTertiaryContainer',
  },
};

/** Each kind of step keeps one colour everywhere, so a step is recognised at a glance. */
export const GROUP_COLORS: Record<StepGroup, ColorPair> = {
  Dials: {container: 'primaryContainer', onContainer: 'onPrimaryContainer'},
  Conversation: {
    container: 'secondaryContainer',
    onContainer: 'onSecondaryContainer',
  },
  Model: {container: 'tertiaryContainer', onContainer: 'onTertiaryContainer'},
  Measure: {container: 'surfaceContainerHigh', onContainer: 'onSurface'},
  Logic: {container: 'surfaceContainerHigh', onContainer: 'onSurface'},
  Code: {container: 'errorContainer', onContainer: 'onErrorContainer'},
};

export const GROUP_HELP: Record<StepGroup, string> = {
  Dials: 'Steering, adapters and making dials',
  Conversation: 'What the model is told',
  Model: 'What the model does',
  Measure: 'Reading and saving results',
  Logic: 'Variables, conditions and loops',
  Code: 'Your own JavaScript, in a sandbox',
};

// --- Text in the app's language ----------------------------------------------

type Strings = Translations['afferent'];

/** A step's name and one-line summary. */
export const stepText = (l: Strings, type: StepType) =>
  l.steps[type] ?? {
    label: STEP_INFO[type].label,
    summary: STEP_INFO[type].summary,
  };

/** A step group's name and what it holds. */
export const groupText = (l: Strings, g: StepGroup) =>
  l.stepGroups[g] ?? {name: g, help: GROUP_HELP[g]};

/**
 * Names, descriptions and setting labels of the built-in experiments come from the
 * language files; your own experiments show exactly what you wrote.
 */
export const experimentText = (l: Strings, exp: Experiment) => {
  const own = exp.builtIn
    ? (l.experiments as Record<string, ExperimentStrings | undefined>)[exp.id]
    : undefined;
  return {
    name: own?.name ?? exp.name,
    description: own?.description ?? exp.description,
    inputLabel: (i: Input) => own?.inputs?.[i.name]?.label ?? i.label,
    inputHelp: (i: Input) => own?.inputs?.[i.name]?.help ?? i.help,
    /** The labels of a choice setting, e.g. the study's button pairs. */
    optionLabel: (i: Input, value: string, fallback: string) =>
      exp.builtIn && i.name === 'pair'
        ? ((l.buttonPairs as Record<string, string>)[value] ?? fallback)
        : fallback,
  };
};

interface ExperimentStrings {
  name: string;
  description: string;
  inputs?: Record<string, {label: string; help?: string}>;
}

/** What a bundled dataset is. */
export const datasetText = (l: Strings, key: string, fallback: string) =>
  (l.datasets as Record<string, string>)[key.replace(/\./g, '_')] ?? fallback;
