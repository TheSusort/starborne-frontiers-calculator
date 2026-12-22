import type { NavigationItem } from '../../constants/navigation';
import type { Ship } from '../../types/ship';

export interface Destination {
    to: string;
    label: string;
    /** Tells apart destinations with the same name, e.g. the two "Ships" pages. */
    detail: string;
}

/** Every page in the navigation; a group gives its name to the pages in it. */
export const pageDestinations = (links: NavigationItem[], group = 'Page'): Destination[] =>
    links.flatMap((link) =>
        link.children
            ? pageDestinations(link.children, link.label)
            : [{ to: link.path, label: link.label, detail: group }]
    );

type JumpShip = Pick<Ship, 'id' | 'name' | 'level' | 'starred'>;

/** Each ship's own page, then autogear for each ship; starred and high-level ships first. */
export const shipDestinations = (ships: JumpShip[]): Destination[] => {
    const sorted = [...ships].sort(
        (a, b) =>
            Number(b.starred ?? false) - Number(a.starred ?? false) ||
            (b.level ?? 0) - (a.level ?? 0) ||
            a.name.localeCompare(b.name)
    );
    const detail = (ship: JumpShip) =>
        ship.level ? `Your ship, level ${ship.level}` : 'Your ship';
    return [
        ...sorted.map((ship) => ({
            to: `/ships/${ship.id}`,
            label: ship.name,
            detail: detail(ship),
        })),
        ...sorted.map((ship) => ({
            to: `/autogear?shipId=${ship.id}`,
            label: `Autogear ${ship.name}`,
            detail: detail(ship),
        })),
    ];
};

const WORD_BREAK = /[\s\-()]+/;

/** Lower is better; `null` when a word of the query matches nothing. */
const matchRank = (destination: Destination, words: string[]): number | null => {
    const label = destination.label.toLowerCase();
    const labelWords = label.split(WORD_BREAK);
    const detail = destination.detail.toLowerCase();
    let rank = 0;
    for (const word of words) {
        if (label.startsWith(word)) continue;
        if (labelWords.some((labelWord) => labelWord.startsWith(word))) rank += 1;
        else if (label.includes(word)) rank += 2;
        else if (detail.includes(word)) rank += 3;
        else return null;
    }
    return rank;
};

/** The destinations that match every word of `query`, best match first, otherwise in given order. */
export const searchDestinations = (
    destinations: Destination[],
    query: string,
    limit: number
): Destination[] => {
    const words = query.toLowerCase().split(WORD_BREAK).filter(Boolean);
    return destinations
        .map((destination) => ({ destination, rank: matchRank(destination, words) }))
        .filter((match): match is { destination: Destination; rank: number } => match.rank !== null)
        .sort((a, b) => a.rank - b.rank)
        .slice(0, limit)
        .map((match) => match.destination);
};
