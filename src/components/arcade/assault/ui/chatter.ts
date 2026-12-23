import type { SectorTheme } from '../../../../utils/arcade/assault/sectors';

export type ChatterSpeaker = 'ally1' | 'ally2' | 'enemy';

export type ChatterCue =
    | 'launch'
    | 'wave'
    | 'heavy'
    | 'boss-warning'
    | 'boss-exposed'
    | 'boss-enraged'
    | 'boss-dead'
    | 'hull-low'
    | 'combo'
    | 'ability-ready'
    | 'salvo-big'
    | 'rings'
    | 'player-dead'
    | `sector-${SectorTheme}`;

export interface ChatterContext {
    /** The player's ship. */
    pilot: string;
    /** The first wingman's name. */
    ally: string;
    boss?: string;
    faction?: string;
}

export interface Chatter {
    speaker: ChatterSpeaker;
    /** `{pilot}`, `{ally}`, `{boss}` and `{faction}` stand for the context's names. */
    text: string;
}

const a1 = (text: string): Chatter => ({ speaker: 'ally1', text });
const a2 = (text: string): Chatter => ({ speaker: 'ally2', text });
const foe = (text: string): Chatter => ({ speaker: 'enemy', text });

/** Only the first wingman says `{ally}`, as it is their own name. */
export const CHATTER: Record<ChatterCue, readonly Chatter[]> = {
    launch: [
        a1('{ally} on your wing. Lead the way, {pilot}.'),
        a2('Engines hot, guns hotter. Let us go, {pilot}.'),
        a1('Clamps released. Try to bring the paint back this time.'),
        a2('Stay close to {pilot}. The frontier eats strays.'),
        a1('All green. Somebody out there is about to have a bad day.'),
    ],
    wave: [
        a1('Contacts ahead. Plenty for everyone.'),
        a2('More of them. I was getting bored.'),
        a1('New formation, dead ahead. Break it up.'),
        a2('Here they come. Paint them before they scatter.'),
        a1('Scopes are lighting up. Weapons free.'),
        foe('{pilot}? Never heard of you. Nobody will again.'),
    ],
    heavy: [
        a1('Big one coming in. Stack your locks on it.'),
        a2('Heavy hull! Small guns will only annoy it.'),
        a1('That is a lot of armour. Give it a full salvo.'),
        a2('Heavy on the scope. It drops repairs if you crack it.'),
    ],
    'boss-warning': [
        a1('Something huge just powered up. That is {boss}.'),
        a2('I know that silhouette. {boss}. Stay sharp.'),
        foe('You flew all this way to die? How polite.'),
        a1('{faction} command ship! It is {boss}!'),
        foe('{boss} does not chase. {boss} waits.'),
    ],
    'boss-exposed': [
        a1('The nodes are down. {boss} is wide open!'),
        a2('Shield collapsed! Everything you have, now!'),
        a1('No more hiding, {boss}. Hit it, {pilot}!'),
        foe('Shields are for cowards. Come closer.'),
    ],
    'boss-enraged': [
        a1('It is bleeding, and it is furious. Watch the pattern!'),
        foe('Enough! I will wear your hull as a trophy!'),
        a2('Faster now. Keep rolling, {pilot}!'),
        foe('You have my full attention. You will regret it.'),
    ],
    'boss-dead': [
        a1('{boss} is breaking up! Beautiful flying, {pilot}!'),
        a2('Scratch one legend. Who is next?'),
        a1('That explosion had its own weather. Well done.'),
        a2('And I never even got to say goodbye.'),
    ],
    'hull-low': [
        a1('You are venting, {pilot}! Roll through the fire!'),
        a2('Your hull is paper. Find a repair drop!'),
        a1('Stay with us, {pilot}. We still need a leader.'),
        a2('Warning lights are not decoration, {pilot}!'),
        foe('I can see daylight through you.'),
    ],
    combo: [
        a1('They are not even slowing you down!'),
        a2('Keep it going, {pilot}. Do not blink.'),
        a1('Leave some for the rest of us!'),
        a2('I stopped counting. You should not.'),
        foe('Who is flying that thing?'),
    ],
    'ability-ready': [
        a1('You are fully charged. Make it count.'),
        a2('All that power and nobody to hit. Fix that.'),
        a1('Main system is ready, {pilot}. Let it rip.'),
        a2('Charge at full. Wait for a crowd.'),
    ],
    'salvo-big': [
        a1('Every missile found a home!'),
        a2('That was not a salvo, that was an eviction.'),
        a1('Clean locks, clean kills. Do it again!'),
        a2('Did you see that? I hope someone recorded it.'),
    ],
    rings: [
        a1('Straight through the rings. Show-off.'),
        a2('Perfect line, {pilot}. Keep threading them.'),
        a1('Those gates have not been flown like that in years.'),
        a2('Textbook. Well, my textbook had fewer explosions.'),
    ],
    'player-dead': [
        a1('{pilot}! {pilot}, answer me!'),
        a2('No. No, no. We lost {pilot}.'),
        foe('Mark the wreck. Collect the salvage.'),
        a1('We will finish this for you, {pilot}.'),
    ],
    'sector-neon': [
        a1('Look at those lights. {faction} built all this to fight in.'),
        a2('Loud, bright and full of raiders. I love it here.'),
        foe('You are in {faction} space. We charge a toll: everything.'),
        a1('Pretty, is it not? Do not stare too long.'),
    ],
    'sector-belt': [
        a1('Rocks ahead, and miners who shoot trespassers.'),
        a2('Your guns can crack the asteroids. Your face can too.'),
        a1('{faction} digs here. We are not on the guest list.'),
        a2('Mind the big ones. The small ones only hurt a lot.'),
    ],
    'sector-graveyard': [
        a1('A whole armada died here. Keep your voice down.'),
        a2('Watch the wreckage. Those spars will not move for you.'),
        foe('Our dead do not rest. Neither will yours.'),
        a1('My scope says these hulls are empty. My scope lies.'),
    ],
    'sector-horizon': [
        a1('That is a black hole. Do not make me say it twice.'),
        a2('Feel that pull? Steer against it, {pilot}.'),
        a1('Light goes in there and does not come out. Fly on.'),
        foe('Everything falls to us in the end.'),
    ],
    'sector-storm': [
        a1('Lightning on every heading. Move when it glows.'),
        a2('Who parks a fleet inside a storm? {faction} does.'),
        foe('The storm is ours. You are only weather.'),
        a1('If your hair stands up, roll.'),
    ],
};

const NAMES = /\{(pilot|ally|boss|faction)\}/g;

/** A line for `cue`, chosen by `random` (0..1), or null when none can be said without a name the
 *  context lacks. The caller decides which enemy speaks, and drops a wingman who is not there. */
export function pickChatter(
    cue: ChatterCue,
    ctx: ChatterContext,
    random: () => number
): Chatter | null {
    const known = (line: Chatter) =>
        [...line.text.matchAll(NAMES)].every(([, name]) => ctx[name as keyof ChatterContext]);
    const lines = CHATTER[cue].filter(known);
    if (lines.length === 0) return null;
    const line = lines[Math.min(lines.length - 1, Math.floor(random() * lines.length))];
    return {
        speaker: line.speaker,
        text: line.text.replace(NAMES, (_, name: keyof ChatterContext) => ctx[name] ?? ''),
    };
}
