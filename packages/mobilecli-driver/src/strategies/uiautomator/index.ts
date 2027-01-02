/**
 * `-android uiautomator`, see `selector.ts`:
 * - `selector.ts`: what a `UiSelector` is
 * - `parser.ts`: the reader of the string
 * - `pattern.ts`: a regular expression of Java in JavaScript
 * - `matcher.ts`: the walk of the tree
 * - `scrollable.ts`: what a `UiScrollable` does, on any device
 * - `device.ts`: the device of a session for it, with mobilecli. Not
 *   exported here, so that the rest does not need a session.
 */
export { UiObjectNotFoundError, UiSelectorSyntaxError, type UiSelector } from './selector.js'
export { parseSelector, parseUiAutomator, type ScrollableCall, type Statement } from './parser.js'
export { findBySelectors, findFirst } from './matcher.js'
export { runScrollable, type UiDevice } from './scrollable.js'
