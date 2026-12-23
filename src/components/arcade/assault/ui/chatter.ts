import type { SectorTheme } from '../../../../utils/arcade/assault/sectors';

export type ChatterSpeaker = 'ally1' | 'ally2' | 'enemy';

export type ChatterCue =
    | 'launch'
    /** Instead of the first lines of a run, for a pilot who has not learned the controls. */
    | 'teach'
    | 'teach-touch'
    /** A saved run is picked up again. */
    | 'saved-run'
    | 'wave'
    | 'heavy'
    | 'contract-taken'
    | 'contract-cleared'
    | 'boss-warning'
    | 'boss-part'
    | 'boss-exposed'
    | 'boss-enraged'
    /** The scenery goes dark around an enraged boss. */
    | 'blackout'
    | 'boss-dead'
    | 'hull-low'
    | 'combo'
    | 'counter'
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
        a2('Same plan as always? Good. I like it when there is no plan.'),
        a1('{ally} here. Fly it like you stole it, {pilot}.'),
    ],
    teach: [
        a1('Hold the left button on them, then let go. Missiles do the rest.'),
        a2('Right button rolls you, {pilot}. It sends their fire back.'),
        a1('Your guns fire by themselves. The left button is for missiles.'),
        a2('Press E when the big dial lights up. You will know why.'),
        a1('Lime light hurts, {pilot}. The right button rolls you through it.'),
        a2('Lock three or more, then let go of the left button. Trust me.'),
    ],
    'teach-touch': [
        a1('Keep a finger down and sweep across them. Missiles will follow.'),
        a2('Tap Roll, {pilot}. It sends their fire right back.'),
        a1('Your guns fire by themselves. You steer, and you lock on.'),
        a2('Tap the big dial when it lights up. You will know why.'),
        a1('Lime light hurts, {pilot}. Tap Roll and go straight through.'),
        a2('A second finger anywhere rolls the ship. Try it.'),
    ],
    'saved-run': [
        a1('There you are, {pilot}. We kept the engines warm.'),
        a2('Back already? They have not even finished reloading.'),
        a1('{ally} here. Everything is exactly as you left it. On fire.'),
        a2('Right where we were, {pilot}. Do not ask what we did meanwhile.'),
        a1('Welcome back. The bad news is that they waited too.'),
        a2('Good, you are here. I was running out of things to say.'),
    ],
    wave: [
        a1('Contacts ahead. Plenty for everyone.'),
        a2('More of them. I was getting bored.'),
        a1('New formation, dead ahead. Break it up.'),
        a2('Here they come. Paint them before they scatter.'),
        a1('Scopes are lighting up. Weapons free.'),
        foe('{pilot}? Never heard of you. Nobody will again.'),
        a2('They brought friends. So did we.'),
        a1('Same colours, same mistakes. Go get them.'),
    ],
    heavy: [
        a1('Big one coming in. Stack your locks on it.'),
        a2('Heavy hull! Small guns will only annoy it.'),
        a1('That is a lot of armour. Give it a full salvo.'),
        a2('Heavy on the scope. It drops repairs if you crack it.'),
        a1('Four locks on the big one, {pilot}. It has earned them.'),
        a2('That thing has its own shadow. Aim for the middle.'),
    ],
    'contract-taken': [
        a1('The amber gate? Of course you took the amber gate.'),
        a2('Half again the pay, twice the trouble. I am in.'),
        a1('Contract signed. No refunds, {pilot}.'),
        a2('I read the small print. There is no small print. Run.'),
        a1('Easy money, they said. They are never the ones flying.'),
        a2('Somebody wants this sector badly. Now it is our problem.'),
    ],
    'contract-cleared': [
        a1('Contract closed. They will have to pay us now.'),
        a2('Paid in full. Something rare is waiting for you, {pilot}.'),
        a1('Put that one on the wall. Nobody else would take it.'),
        a2('Told you it was easy money. My hands are only shaking a bit.'),
        a1('Signed, flown, delivered. Beautiful work, {pilot}.'),
        a2('Bonus earned. Let us never do that again. Unless it pays.'),
    ],
    'boss-warning': [
        a1('Something huge just powered up. That is {boss}.'),
        a2('I know that silhouette. {boss}. Stay sharp.'),
        foe('You flew all this way to die? How polite.'),
        a1('{faction} command ship! It is {boss}!'),
        foe('{boss} does not chase. {boss} waits.'),
        a2('{boss}. I was hoping for anybody else.'),
        foe('Come closer. I want to remember your face.'),
    ],
    'boss-part': [
        a1('One gun less! It just lost that attack.'),
        a2('There goes a weapon. Take it apart, {pilot}!'),
        a1('That one will not fire again. Next!'),
        foe('Take it. I have others.'),
        a2('Piece by piece. It is running out of tricks.'),
        foe('A scratch! You have barely touched me!'),
    ],
    'boss-exposed': [
        a1('Its weapons are gone. {boss} is wide open!'),
        a2('Shield collapsed! Everything you have, now!'),
        a1('No more hiding, {boss}. Hit it, {pilot}!'),
        foe('Shields are for cowards. Come closer.'),
        a2('I can see its core! Do not let it breathe!'),
        a1('That is bare hull, {pilot}. Burn it down!'),
    ],
    'boss-enraged': [
        a1('It is bleeding, and it is furious. Watch the pattern!'),
        foe('Enough! I will wear your hull as a trophy!'),
        a2('Faster now. Keep rolling, {pilot}!'),
        foe('You have my full attention. You will regret it.'),
        a1('It is throwing everything at you. That means it is scared.'),
        foe('If I burn, {pilot}, you burn with me!'),
    ],
    blackout: [
        a1('It drew every light in the sector. Follow the lime glow!'),
        a2('Who turned off the sky?'),
        foe('Now you fight in my dark.'),
        a1('I lost the horizon. You still have your guns, {pilot}.'),
        a2('Lights out. Whatever still glows, shoot it or dodge it.'),
        foe('Look around you. Nobody will see you fall.'),
    ],
    'boss-dead': [
        a1('{boss} is breaking up! Beautiful flying, {pilot}!'),
        a2('Scratch one legend. Who is next?'),
        a1('That explosion had its own weather. Well done.'),
        a2('And I never even got to say goodbye.'),
        a1('Mark the date. {boss} is off the board.'),
        a2('Somewhere a very expensive insurance claim just started.'),
    ],
    'hull-low': [
        a1('You are venting, {pilot}! Roll through the fire!'),
        a2('Your hull is paper. Find a repair drop!'),
        a1('Stay with us, {pilot}. We still need a leader.'),
        a2('Warning lights are not decoration, {pilot}!'),
        foe('I can see daylight through you.'),
        a1('One more hit like that and we carry you home in a bag.'),
    ],
    combo: [
        a1('They are not even slowing you down!'),
        a2('Keep it going, {pilot}. Do not blink.'),
        a1('Leave some for the rest of us!'),
        a2('I stopped counting. You should not.'),
        foe('Who is flying that thing?'),
        a1('Whatever you are doing, do not stop doing it.'),
    ],
    counter: [
        a1('Right back in their teeth! What timing!'),
        a2('You waited for that. You actually waited for that.'),
        a1('Return to sender. Again, {pilot}!'),
        foe('Impossible. That was our own shot!'),
        a2('My heart stopped. Yours did not even speed up, did it?'),
        a1('That is how the old pilots did it. The ones who got old.'),
    ],
    'ability-ready': [
        a1('You are fully charged. Make it count.'),
        a2('All that power and nobody to hit. Fix that.'),
        a1('Main system is ready, {pilot}. Let it rip.'),
        a2('Charge at full. Wait for a crowd.'),
        a1('Core is singing, {pilot}. Give it something to do.'),
        a2('You are glowing. That usually means use it.'),
    ],
    'salvo-big': [
        a1('Every missile found a home!'),
        a2('That was not a salvo, that was an eviction.'),
        a1('Clean locks, clean kills. Do it again!'),
        a2('Did you see that? I hope someone recorded it.'),
        a1('One trigger, one very short battle.'),
        foe('Regroup! Regroup! Where is everyone?'),
    ],
    rings: [
        a1('Straight through the rings. Show-off.'),
        a2('Perfect line, {pilot}. Keep threading them.'),
        a1('Those gates have not been flown like that in years.'),
        a2('Textbook. Well, my textbook had fewer explosions.'),
        a1('All of them. You are going to be unbearable tonight.'),
        a2('I would clap, but then I would have to let go.'),
    ],
    'player-dead': [
        a1('{pilot}! {pilot}, answer me!'),
        a2('No. No, no. We lost {pilot}.'),
        foe('Mark the wreck. Collect the salvage.'),
        a1('We will finish this for you, {pilot}.'),
        a2('{pilot} is down. Everyone, break off. Break off!'),
        foe('Another name for the wall.'),
    ],
    'sector-neon': [
        a1('Look at those lights. {faction} built all this to fight in.'),
        a2('Loud, bright and full of raiders. I love it here.'),
        foe('You are in {faction} space. We charge a toll: everything.'),
        a1('Pretty, is it not? Do not stare too long.'),
        a2('The bass comes up through the hull here. Fly on the beat.'),
        foe('Fresh ships! Somebody turn up the music!'),
    ],
    'sector-belt': [
        a1('Rocks ahead, and miners who shoot trespassers.'),
        a2('Your guns can crack the asteroids. Your face can too.'),
        a1('{faction} digs here. We are not on the guest list.'),
        a2('Mind the big ones. The small ones only hurt a lot.'),
        foe('Private claim. Leave your ship and walk.'),
        a1('Keep shooting the rocks, {pilot}. They will not shoot back.'),
    ],
    'sector-graveyard': [
        a1('A whole armada died here. Keep your voice down.'),
        a2('Watch the wreckage. Those spars will not move for you.'),
        foe('Our dead do not rest. Neither will yours.'),
        a1('My scope says these hulls are empty. My scope lies.'),
        a2('Spars ahead. Over or under, {pilot}, but pick early.'),
        foe('There is room here for one more wreck.'),
    ],
    'sector-horizon': [
        a1('That is a black hole. Do not make me say it twice.'),
        a2('Feel that pull? Steer against it, {pilot}.'),
        a1('Light goes in there and does not come out. Fly on.'),
        foe('Everything falls to us in the end.'),
        a2('My clock just ran backwards. That is probably fine.'),
        foe('Do you hear it calling? It knows your name.'),
    ],
    'sector-storm': [
        a1('Lightning on every heading. Move when it glows.'),
        a2('Who parks a fleet inside a storm? {faction} does.'),
        foe('The storm is ours. You are only weather.'),
        a1('If your hair stands up, roll.'),
        a2('Red sky at night, everybody dies. That is the saying here.'),
        foe('Kneel to the storm, or be struck by it.'),
    ],
};

const NAMES = /\{(pilot|ally|boss|faction)\}/g;

/**
 * A line for `cue`, chosen by `random` (0..1), or null when none can be said without a name the
 * context lacks. The caller decides which enemy speaks, and drops a wingman who is not there.
 * `said` keeps lines from being heard twice before the rest of their cue has been: the line's text
 * is added to it, and a cue used up starts over.
 */
export function pickChatter(
    cue: ChatterCue,
    ctx: ChatterContext,
    random: () => number,
    said?: Set<string>
): Chatter | null {
    const known = CHATTER[cue].filter((line) =>
        [...line.text.matchAll(NAMES)].every(([, name]) => ctx[name as keyof ChatterContext])
    );
    if (known.length === 0) return null;
    let lines = known.filter((line) => !said?.has(line.text));
    if (lines.length === 0) {
        for (const { text } of known) said?.delete(text);
        lines = known;
    }
    const line = lines[Math.min(lines.length - 1, Math.floor(random() * lines.length))];
    said?.add(line.text);
    return {
        speaker: line.speaker,
        text: line.text.replace(NAMES, (_, name: keyof ChatterContext) => ctx[name] ?? ''),
    };
}
