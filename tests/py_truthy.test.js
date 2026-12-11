/**
 * Tests for py_truthy in js/lib.js.
 *
 * py_truthy tells whether Python's `if value:` would pass. The expected results
 * below are Python's bool(value) for the same value.
 *
 * setup-globals.cjs puts py_truthy into scope.
 */

describe('py_truthy', () => {
    test.each([
        [{}, false],
        [[], false],
        [null, false],
        [undefined, false],
        [false, false],
        [0, false],
        [0.0, false],
        ['', false],
        [{ a: 1 }, true],
        [{ a: null }, true],
        [[0], true],
        [[null], true],
        [true, true],
        [1, true],
        [-1, true],
        ['0', true],
        [' ', true],
    ])('%j gives %j', (value, expected) => {
        expect(py_truthy(value)).toBe(expected);
    });
});
