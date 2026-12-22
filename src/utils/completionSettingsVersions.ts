/**
 * Completion settings version constants and migration utilities
 *
 * This file handles the versioning and migration of completion settings.
 * It contains the default completion settings and migration logic.
 *
 * When adding new settings:
 * 1. Add the setting to defaultCompletionParams
 * 2. Increment CURRENT_COMPLETION_SETTINGS_VERSION
 * 3. Add a migration step in migrateCompletionSettings to handle the new setting
 */

import {CompletionParams} from './completionTypes';

// Current version of the completion settings schema
// Increment this when adding new settings or changing existing ones
export const CURRENT_COMPLETION_SETTINGS_VERSION = 9;

/**
 * Default completion parameters used throughout the app
 */
export const defaultCompletionParams: CompletionParams = {
  // App-specific properties
  version: CURRENT_COMPLETION_SETTINGS_VERSION, // Schema version for migrations
  include_thinking_in_context: false, // Whether to include thinking parts in the context sent to the model

  // llama.rn API properties
  prompt: '',
  n_predict: -1, // The maximum number of tokens to predict when generating text. -1 = unlimited (until EOS).
  temperature: 0.7, // The randomness of the generated text.
  top_k: 40, // Limit the next token selection to the K most probable tokens.
  top_p: 0.9, // Limit the next token selection to a subset of tokens with a cumulative probability above a threshold P.
  min_p: 0.05, //The minimum probability for a token to be considered, relative to the probability of the most likely token.
  xtc_threshold: 0.1, // Sets a minimum probability threshold for tokens to be removed.
  xtc_probability: 0.0, // Sets the chance for token removal (checked once on sampler start)
  typical_p: 1.0, // Enable locally typical sampling with parameter p. Default: `1.0`, which is disabled.
  penalty_last_n: 64, // Last n tokens to consider for penalizing repetition. Default: `64`, where `0` is disabled and `-1` is ctx-size.
  penalty_repeat: 1.1, // Control the repetition of token sequences in the generated text. Values near 2.0 visibly damage wording.
  penalty_freq: 0.05, // Repeat alpha frequency penalty. (Helps prevent word repetition)
  penalty_present: 0.05, // Repeat alpha presence penalty. (Helps prevent topic repetition)
  mirostat: 0, //Enable Mirostat sampling, controlling perplexity during text generation. Default: `0`, where `0` is disabled, `1` is Mirostat, and `2` is Mirostat 2.0.
  mirostat_tau: 5, // Set the Mirostat target entropy, parameter tau. Default: `5.0`
  mirostat_eta: 0.1, // Set the Mirostat learning rate, parameter eta.  Default: `0.1`
  seed: -1,
  n_probs: 0, // If greater than 0, the response also contains the probabilities of top N tokens for each generated token given the sampling settings.
  stop: ['</s>'],
  jinja: true, // Whether to use Jinja templating for chat formatting
  enable_thinking: false, // Whether to enable thinking mode for compatible models
  // emit_partial_completion: true, // This is not used in the current version of llama.rn
};

/**
 * Migrates completion settings to the latest version
 * @param settings The settings object to migrate
 * @returns The migrated settings object
 */
export function migrateCompletionSettings(settings: any): any {
  // Clone the settings to avoid modifying the original
  const migratedSettings = {...settings};

  // If no version is specified, assume it's the initial version (0)
  if (migratedSettings.version === undefined) {
    migratedSettings.version = 0;
  }

  // Apply migrations sequentially
  if (migratedSettings.version < 1) {
    // Migration to version 1: Add include_thinking_in_context
    migratedSettings.include_thinking_in_context =
      defaultCompletionParams.include_thinking_in_context;
    migratedSettings.version = 1;
  }

  if (migratedSettings.version < 2) {
    // Migration to version 2: Add jinja parameter
    migratedSettings.jinja = defaultCompletionParams.jinja;
    migratedSettings.version = 2;
  }

  // Add future migrations here as needed
  if (migratedSettings.version < 3) {
    // Migration to version 3: Add enable_thinking parameter
    migratedSettings.enable_thinking = defaultCompletionParams.enable_thinking;
    migratedSettings.version = 3;
  }

  if (migratedSettings.version < 4) {
    // Migration to version 4: Change n_predict default to -1 (unlimited)
    // Only migrate if user still has the old default; preserve intentional custom values
    if (migratedSettings.n_predict === 1024) {
      migratedSettings.n_predict = defaultCompletionParams.n_predict;
    }
    migratedSettings.version = 4;
  }

  if (migratedSettings.version < 5) {
    // Migration to version 5: Update repetition penalties to prevent looping
    if (migratedSettings.penalty_repeat === 1.0) {
      migratedSettings.penalty_repeat = defaultCompletionParams.penalty_repeat;
    }
    if (migratedSettings.penalty_freq === 0.0) {
      migratedSettings.penalty_freq = defaultCompletionParams.penalty_freq;
    }
    if (migratedSettings.penalty_present === 0.0) {
      migratedSettings.penalty_present = defaultCompletionParams.penalty_present;
    }
    migratedSettings.version = 5;
  }

  if (migratedSettings.version < 6) {
    // Migration to version 6: Change enable_thinking default to false
    // Only migrate if user still has the old default (true); preserve intentional custom values
    if (migratedSettings.enable_thinking === true) {
      migratedSettings.enable_thinking = false;
    }
    migratedSettings.version = 6;
  }

  if (migratedSettings.version < 7) {
    // Migration to version 7: Update penalty_repeat to the new default
    // Only migrate if user still has the old default (1.1); preserve intentional custom values
    if (migratedSettings.penalty_repeat === 1.1) {
      migratedSettings.penalty_repeat = defaultCompletionParams.penalty_repeat;
    }
    migratedSettings.version = 7;
  }

  if (migratedSettings.version < 8) {
    // Migration to version 8: Change include_thinking_in_context default to false
    // and refine global temperature/top_p defaults.
    // Only migrate if user still has the old defaults; preserve intentional custom values
    if (migratedSettings.include_thinking_in_context === true) {
      migratedSettings.include_thinking_in_context = false;
    }
    if (migratedSettings.temperature === 0.7) {
      migratedSettings.temperature = defaultCompletionParams.temperature;
    }
    if (migratedSettings.top_p === 0.95) {
      migratedSettings.top_p = defaultCompletionParams.top_p;
    }
    migratedSettings.version = 8;
  }

  if (migratedSettings.version < 9) {
    // Version 9 lowers the penalty_repeat default from 2.0 to 1.1. Existing
    // chats keep their value; see migrateNewChatSettings for new ones.
    migratedSettings.version = 9;
  }

  return migratedSettings;
}

/**
 * Migrates the settings new chats start from. Unlike existing chats, these also
 * move from the old penalty_repeat default (2.0) to the new one.
 */
export function migrateNewChatSettings(settings: any): any {
  const migrated = migrateCompletionSettings(settings);
  if ((settings.version ?? 0) < 9 && settings.penalty_repeat === 2.0) {
    migrated.penalty_repeat = defaultCompletionParams.penalty_repeat;
  }
  return migrated;
}
