/** A mention of a partner in an upgrade's description: "With Burner, ..." or "... with Shield". */
const PARTNER = /\b[Ww]ith ([A-Z]\w*(?: [A-Z]\w*)*)/g;

/** An upgrade's words, from the first sentence that names another upgrade on apart from its own
 *  effect before it. */
export function synergyOf(description: string): {
    effect: string;
    /** What it does together with its partners; null for an upgrade that has none. */
    pair: string | null;
    /** The partners' names. */
    partners: string[];
} {
    const partners = [...description.matchAll(PARTNER)].map(([, name]) => name);
    if (partners.length === 0) return { effect: description, pair: null, partners };
    const sentences = description.split(/(?<=[.!]) /);
    const first = sentences.findIndex((s) => s.search(PARTNER) >= 0);
    return {
        effect: sentences.slice(0, first).join(' '),
        pair: sentences.slice(first).join(' '),
        partners,
    };
}
