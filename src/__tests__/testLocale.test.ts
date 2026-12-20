import { describe, expect, it } from 'vitest';

// Many UI tests assert en-US grouping ("3,215"). `vite.config.ts` pins LANG/LC_ALL for the test
// workers; if this fails, that pin is not reaching them and those tests fail on any
// non-English shell.
describe('test environment locale', () => {
    it('formats numbers as en-US regardless of the shell locale', () => {
        expect((3215).toLocaleString()).toBe('3,215');
    });
});
