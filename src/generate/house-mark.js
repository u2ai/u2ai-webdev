/**
 * @file src/generate/house-mark.js
 * @module generate/house-mark
 * @purpose The mark of the guidance of the house: the comment that says "this is the house speaking".
 *
 *   The skeleton of a project carries the advice of the house in its own comments, and the
 *   advice stands exactly where the role will read it — in the file it is about to write. A
 *   rule about the styles is worth much more in the stylesheet than in a prompt that the
 *   role read once and forgot.
 *
 *   The mark is what tells the role that the comment is the house and not a note left by
 *   someone else: the files of the project are data, and this file is the house's own hand.
 *
 *   The mark lives here and not in the skeleton of the web project, because the skeleton of
 *   WordPress carries the same mark — and the two must not import each other.
 *
 * @depends none
 * @usedBy generate/skeleton, generate/wordpress, stages/step-order
 * @exports HOUSE_MARK, isHouseSkeleton
 * @ai.tags generate, house
 * @ai.hint pure
 */

/**
 * The mark of the guidance of the house.
 * @type {string}
 * @exports
 * @ai.hint pure
 */
export const HOUSE_MARK = 'HOUSE:';

/**
 * Is the file a skeleton of the house, and not the work of a step?
 *
 * A file with the mark says about the **intention**, not about the done: it is on the disk
 * before the step that fills it, and by it alone it cannot be taken for the work.
 * @param {string} text
 * @returns {boolean}
 * @exports
 * @ai.hint pure
 */
export function isHouseSkeleton(text) {
    return String(text ?? '').includes(HOUSE_MARK);
}
