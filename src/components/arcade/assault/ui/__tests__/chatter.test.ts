import { describe, expect, it } from 'vitest';
import { SECTORS } from '../../../../../utils/arcade/assault/sectors';
import { CHATTER, pickChatter, type ChatterCue } from '../chatter';

const CUES = Object.keys(CHATTER) as ChatterCue[];
const ctx = { pilot: 'Nayra', ally: 'Refine', boss: 'Meatshield', faction: 'Marauders' };
/** Every line of a cue, spoken in `context`. */
const spoken = (cue: ChatterCue, context: Parameters<typeof pickChatter>[1]) =>
    CHATTER[cue].map((_, i) => pickChatter(cue, context, () => (i + 0.5) / CHATTER[cue].length));

describe('pickChatter', () => {
    it.each(CUES)('%s has at least 6 different lines', (cue) => {
        const lines = CHATTER[cue].map((l) => l.text);
        expect(lines.length).toBeGreaterThanOrEqual(6);
        expect(new Set(lines).size).toBe(lines.length);
    });

    it.each(CUES)(
        '%s fits the radio box, in plain characters, with every name filled in',
        (cue) => {
            for (const line of spoken(cue, ctx)) {
                expect(line?.text.length).toBeLessThanOrEqual(70);
                expect(line?.text).toMatch(/^[ -z]+$/);
            }
        }
    );

    it('has lines for every sector', () => {
        for (const { theme } of SECTORS) expect(CHATTER[`sector-${theme}`]).toBeDefined();
    });

    it('names a control in every teaching line that fits the device', () => {
        for (const { text } of CHATTER.teach) {
            expect(text).toMatch(/left button|right button|Right button|press E|Press E/);
        }
        for (const { text } of CHATTER['teach-touch']) expect(text).not.toMatch(/button|\bE\b/);
    });

    it('lets only the first wingman say their own name', () => {
        const lines = Object.values(CHATTER).flat();
        const named = lines.filter((l) => l.text.includes('{ally}'));
        expect(named.length).toBeGreaterThan(0);
        expect(named.every((l) => l.speaker === 'ally1')).toBe(true);
    });

    it('leaves out lines that need a name it was not given', () => {
        const bare = { pilot: 'Nayra', ally: 'Refine' };
        for (const cue of CUES) {
            for (const line of spoken(cue, bare)) expect(line?.text ?? '').not.toMatch(/[{}]/);
        }
        expect(spoken('boss-warning', ctx).some((l) => l?.text.includes('Meatshield'))).toBe(true);
    });

    it('follows the random source, up to and including 1', () => {
        const all = CHATTER.launch;
        expect(pickChatter('launch', ctx, () => 0)?.speaker).toBe(all[0].speaker);
        expect(pickChatter('launch', ctx, () => 1)?.text).toBe(
            all[all.length - 1].text.replace('{ally}', ctx.ally).replace('{pilot}', ctx.pilot)
        );
    });

    it('says every line of a cue before it repeats one', () => {
        const said = new Set<string>();
        const { length } = CHATTER.counter;
        const round = () =>
            Array.from({ length }, () => pickChatter('counter', ctx, () => 0.4, said)?.text);
        expect(new Set(round()).size).toBe(length);
        expect(new Set(round()).size).toBe(length);
        pickChatter('wave', ctx, () => 0, said);
        expect(new Set(round()).size).toBe(length);
    });
});
