/**
 * @file test/helpers/house.js
 * @module test/helpers/house
 * @purpose The house of the models for the tests of the ladders and the ranks.
 *
 *   The default config of the run answers on one model of the DeepSeek and names no role of
 *   the house (`house.models` is empty). The tests of the ladders need a family of more
 *   than one model and the roles of the house, so they build this house by hand: the GPT
 *   family and the roles of the house on it.
 *
 * @depends config
 * @exports gptHouseConfig
 * @ai.tags test, model, ranks
 */

import { defaults } from '../../src/config.js';

/**
 * A config with the GPT family and the roles of the house on it.
 *
 * @param {object} [overrides] the fields to change after the house is built
 * @returns {object}
 * @exports
 * @ai.hint pure
 */
export function gptHouseConfig(overrides = {}) {
    const config = structuredClone(defaults);
    config.model = 'family:gpt';
    config.house.models = {
        styler: 'family:gpt',
        builder: 'family:gpt',
        architect: 'family:gpt',
        artist: 'family:gpt',
        animator: 'family:gpt',
        markup: 'family:gpt',
        coder: 'family:gpt',
        advisor: 'family:gpt',
        inspector: 'family:gpt',
    };
    return { ...config, ...overrides };
}
