/**
 * Tests for convert_to_int in js/lib.js.
 *
 * convert_to_int is a copy of the function of the same name in 4CAT's
 * common/lib/helpers.py, which returns Python's int(value), or the fallback
 * when that fails. The expected results below are what Python gives, apart
 * from the two marked otherwise.
 *
 * setup-globals.cjs puts convert_to_int into scope.
 */

describe('convert_to_int', () => {
    test.each([
        [7, 7],
        [-3, -3],
        [2.9, 2],
        [-2.9, -2],
        [true, 1],
        [false, 0],
        ['1', 1],
        ['-12', -12],
        ['+4', 4],
        ['007', 7],
        [' 42\n', 42],
    ])('%j gives %j', (value, expected) => {
        expect(convert_to_int(value, 'fallback')).toEqual(expected);
    });

    test.each([
        ['1.5'],
        ['1e3'],
        ['0x10'],
        ['12abc'],
        [''],
        ['- 1'],
        [null],
        [undefined],
        [[1]],
        [{}],
        [NaN],
        // Python's int() reads these two as 1000 and 12
        ['1_000'],
        ['١٢'],
    ])('%j gives the fallback', (value) => {
        expect(convert_to_int(value, 'fallback')).toBe('fallback');
    });

    test('the fallback is 0 unless given', () => {
        expect(convert_to_int('x')).toBe(0);
    });
});
