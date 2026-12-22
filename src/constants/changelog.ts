import { ChangelogEntry } from '../types/changelog';

// Accumulates between releases. `npm run release` folds these into a new ChangelogEntry at the
// top of CHANGELOG, bumps CURRENT_VERSION in `version.ts` and empties this array — all three
// together, because a bumped version whose entries are still unreleased shows users a what's-new
// dialog listing nothing. Do it by hand only if that script cannot.
export const UNRELEASED_CHANGES: string[] = [
    "Combat simulator: Ironclad's block now adds to Voidshade and Nebula Nullifier reductions.",
    "Combat simulator: Iridium's crit damage reduction now stacks with the Hardened set.",
    "Ship stats and autogear: Iridium's crit damage reduction now stacks with Hardened.",
    'Ship details: gear equipped or removed there now stays after a reload.',
    'Ship details: deleting a ship now asks for confirmation first.',
    'Ships: moving gear from another ship now asks before taking it.',
    'Implants: equipping an implant another ship wears now moves it over.',
    'Gear: deleting an equipped piece now warns you and empties its slot.',
    'Gear: adding or deleting a piece no longer reloads your whole inventory.',
    'Engineering: the role you pick now stays selected when creating stats.',
    'Ship stats: sub-roles such as Defender(Security) now get engineering bonuses.',
    'Gear: default sorting now puts more stars and higher levels first.',
    'Ships: newly added ships can be deleted, starred and equipped immediately.',
    'Ships: removed refits now stay removed after a reload.',
    'Ships: saving a ship no longer duplicates newly added refits.',
    'Ships: removing a refit or stat no longer submits the form.',
    'Simulation: moving implants from other ships now saves correctly.',
    'Simulation: saving after unequipping gear or implants now takes effect.',
    'Simulation: saving no longer jumps back to the ship you arrived with.',
    'Profiles: switching profile no longer carries over wishlist, loadouts or encounters.',
    'Loadouts: team loadouts with empty gear slots now save.',
    'Loadouts: a failed loadout save no longer reports success.',
    'Loadouts: picking gear on a loadout now changes only that slot.',
    'Loadouts: an interrupted save no longer empties the stored loadout.',
    'Simulation: unsaved gear and implant choices now survive a failed save.',
    'Loadouts: renaming a loadout now keeps the gear saved in it.',
    'Loadouts: equipping a team now skips ships you no longer have.',
    'Loadouts: deleting a loadout now asks for confirmation first.',
    'Ships: gear and implant pickers now show readable slot names.',
    'Account: a failed account deletion now keeps your local data.',
    'Import: merged identical ships now keep the gear a copy wore.',
    'Import: re-importing now keeps the role you gave a ship.',
    'Backup: restoring while signed in now restores your gear wishlist.',
    'Encounters: ship order now survives backup restore and sign-in sync.',
    'Encounters: shared formations now show their ships to other players.',
    'Combat simulator: a failed ship load no longer drops ships from your setup.',
    'Images: one image that fails to load no longer hides the next.',
    'Speed Calculator: a buff two skills grant now counts only once.',
    'Defense Calculator: duplicate buffs now count once in Theoretical EHP.',
    'Bounty Credits: auto-sell now needs both star rank and rarity to match.',
];

export const CHANGELOG: ChangelogEntry[] = [
    {
        version: '1.99.0',
        date: '2026-12-21',
        changes: [
            "Hit deconstruction: new defender mode estimates the attacker's attack and crit damage.",
        ],
    },
    {
        version: '1.98.0',
        date: '2026-12-19',
        changes: [
            'Speed Calculator: redesigned with a speed ladder and a base-speed band.',
            'Beacon Calculator: redesigned with odds curves and your combined chance.',
            'Chrono Reaver: redesigned with round-by-round charge lanes per ship.',
            'Hit Deconstruction: redesigned; results update live as you type.',
        ],
    },
    {
        version: '1.97.0',
        date: '2026-12-11',
        changes: [
            'Combat simulator: the Menace implant can now boost critical counter-attacks and procs.',
            'Rank-Up Calculator: see how many common and uncommon ships reach rank 6.',
        ],
    },
    {
        version: '1.96.0',
        date: '2026-12-07',
        changes: [
            '9 combat simulator fixes and adjustments.',
            'AI assistants: the simulator tools can now fight bounty boss encounters.',
        ],
    },
    {
        version: '1.95.0',
        date: '2026-12-06',
        changes: [
            '6 combat simulator fixes and adjustments.',
            'Bounty bosses: Abyssal General Colosso and his Major Grands can now be fought.',
            'Bounty bosses: Abyssal Eelun Naphula (level 33) and her escorts can now be fought.',
            'Bounty bosses: Eelun gains one charge per killing attack, however many allies die.',
        ],
    },
    {
        version: '1.94.0',
        date: '2026-12-06',
        changes: [
            'Arcade: Valentine and Nifo now show their official 3D ship models.',
            'Bounty bosses: Fenri, Colosso, Eelun and escorts now use their in-game stats.',
            'Bounty bosses: Abyssal Mamma Maglienza (level 33) and her Capos can now be fought.',
            "Bounty bosses: Mamma Maglienza's purges now spare ships with the affinity advantage.",
        ],
    },
    {
        version: '1.93.0',
        date: '2026-12-03',
        changes: [
            'AI assistants: fleet reads now include affinity, faction and ship copies.',
            'AI assistants: can now search your gear inventory.',
            'AI assistants: can now read your engineering stats.',
            'AI assistants: can now read your saved loadouts and teams.',
        ],
    },
    {
        version: '1.92.0',
        date: '2026-12-02',
        changes: [
            "Combat simulator: Valentine's damage and damage reduction now grow as its HP drops.",
        ],
    },
    {
        version: '1.91.1',
        date: '2026-11-20',
        changes: [
            'Combat simulator: Provoke now takes priority over Taunt when choosing a target.',
        ],
    },
    {
        version: '1.91.0',
        date: '2026-11-17',
        changes: [
            'Statistics: Engineering tab now shows role and stat names properly.',
            'Statistics: top two engineering leaderboard names are no longer hidden.',
            'Bounty bosses: Abyssal Fenri Khaliriz and his Torpedoes can now be fought.',
        ],
    },
    {
        version: '1.90.0',
        date: '2026-11-16',
        changes: [
            'Bounty bosses: Eelun Naphula and escorts can now be fought in the simulator.',
            '5 combat simulator fixes and adjustments.',
        ],
    },
    {
        version: '1.89.0',
        date: '2026-11-14',
        changes: [
            'Bounty bosses: General Colosso and his Major Grand escorts can now be fought.',
            '6 combat simulator fixes and adjustments.',
        ],
    },
    {
        version: '1.88.0',
        date: '2026-11-12',
        changes: [
            'Combat simulator: redesigned page with a pinned Run bar and results up front.',
            'Combat simulator: results lead with a verdict and a per-ship damage breakdown.',
            'Combat simulator: playback has speed control, target lines and floating buff text.',
            'Combat simulator: hover a ship for its buffs and debuffs and their sources.',
            'Combat simulator: bounty bosses and ships now show their portraits in playback.',
            '2 combat simulator fixes and adjustments.',
        ],
    },
    {
        version: '1.87.0',
        date: '2026-11-11',
        changes: [
            '6 combat simulator fixes and adjustments.',
            'Bounty bosses: Mamma Maglienza and her Capo escorts can now be fought.',
            'Bounty bosses: Fenri Khaliriz can now be fought in the combat simulator.',
            'Gear wishlist: entries show their match count; click one to see its gear.',
            'Gear wishlist: entry names are optional and generated from the filters.',
            'Gear wishlist: deleting an entry now asks you to confirm before it goes.',
            'Gear wishlist: adding or editing an entry now scrolls up to the form.',
            'Gear wishlist: entries can now be duplicated with one click.',
            'Gear wishlist: entries can now be reordered with up and down buttons.',
            'Gear wishlist: failed saves and deletes now show an error message.',
            'Gear wishlist: main stat options narrow to what the selected slots can roll.',
            'Gear wishlist: the gear set picker can now be filtered by name.',
            'Gear wishlist: results can now hide gear already equipped on ships.',
            'Gear wishlist: results can now hide every levelled piece, not just maxed ones.',
            'Gear wishlist: entries can target a ship or role and rank their matches.',
            'Gear wishlist: Upgrade Analysis can save its settings as a wishlist entry.',
            'Gear wishlist: targeted entries open in Upgrade Analysis with one click.',
            'Gear wishlist: entries with five or more substats now match four-substat pieces.',
            'Import summary: wishlist hits for targeted entries show upgrade value, best first.',
            'Import summary: Notable Gear and Wishlist Hits now both show after an import.',
            'Import summary: a piece matching several wishlist entries now appears once.',
            'Gear wishlist: entries can be sorted into named, collapsible, reorderable groups.',
            'Gear wishlist: build entries for a ship from its autogear settings.',
            'Gear wishlist: the Ambush gear set can now be picked as a filter.',
        ],
    },
    {
        version: '1.86.0',
        date: '2026-11-05',
        changes: ['Gear: new Viral set — DoTs from active and charged skills last longer.'],
    },
    {
        version: '1.85.1',
        date: '2026-11-03',
        changes: [
            'App updates: a banner now lets you choose when to refresh.',
            'Arcade: ship models now recover automatically after a site update.',
            '4 combat simulator fixes and adjustments.',
            'Ship data: LUXX, Ripper and Sokol updated to the latest game patch.',
            'Ship database: the "control" skill keyword now lists which effects count.',
        ],
    },
    {
        version: '1.85.0',
        date: '2026-10-29',
        changes: ['Shared encounters: authors now appear under their profile username.'],
    },
    {
        version: '1.84.0',
        date: '2026-10-29',
        changes: [
            'Account: logging out now signs out only this browser, not every device.',
            'Autogear: current configuration now ignores "Assume all gear is calibrated".',
            'Simulator and calculators: defense now reduces damage by the exact in-game formula.',
            "Combat simulator: Lionheart's Defense Up II now goes to himself only.",
            'Ship database: clicking a skill button keeps its tooltip open until you click elsewhere.',
            'Arcade: refreshed start screen with your best run up front.',
            "Arcade: leaderboard now shows each pilot's distance and credits.",
        ],
    },
    {
        version: '1.83.0',
        date: '2026-10-27',
        changes: [
            'Arcade: checkpoints now include DPS, TANK and HEAL races against the gate ship.',
            'Arcade: new 3v3 checkpoint challenge with two random allies from your fleet.',
            'Arcade: time slows before each checkpoint so you can read the challenge.',
            'Arcade: checkpoint gates now show the rival ships as portraits.',
            'Arcade: tied checkpoint challenges are now a draw with no reward or penalty.',
            'Combat simulator: battles now play turn by turn on animated hex boards.',
            'Combat simulator: new small grid option places both teams on seven cells.',
        ],
    },
    {
        version: '1.82.1',
        date: '2026-10-27',
        changes: [
            '4 combat simulator fixes and adjustments.',
            'Arcade: pressing duck mid-jump now drops you straight into a duck.',
            'Arcade: pressing jump while ducking now jumps at once.',
            'Arcade: last-moment dodges now pay chained near-miss bonus points.',
            'Arcade: collecting two full credit trails in a row now doubles credits.',
            '6 arcade tweaks and fixes.',
        ],
    },
    {
        version: '1.82.0',
        date: '2026-10-26',
        changes: [
            '15 combat simulator fixes and adjustments.',
            'Arcade: ducking ships now draw whole instead of clipping into the track.',
            'Ship database: skill tooltips now explain cleanse, purge, steal, charge and extra-action effects.',
            'Gear scores: now refresh when stat priorities, set priorities or implants change.',
            'Import: stats the calculator does not recognise are now skipped cleanly.',
            'Site: faster first load and a much smaller offline download.',
            "Healing calculator: the round chart's Crit marker now shows critical repairs.",
            '6 squad leader fixes and adjustments.',
        ],
    },
    {
        version: '1.81.2',
        date: '2026-10-21',
        changes: [
            'Home page: refreshed banners featuring Arcade, Combat Simulator, Bounty Credits and Game Basics.',
            'Home page: features are now grouped by area, with new ones marked.',
            'Home page: shows the latest changelog entry.',
            'Home page: returning players now see their fleet, last import and a continue link.',
            'Home page: the Arcade top score is now shown with a Play button.',
            'Home page: the Combat Simulator card now opens the combat simulator.',
            'Home page: banner carousel now supports swipe and shows slide progress.',
            'Arcade: ducking ships now skid, their tail swinging out to a random side.',
            'Autogear: Find Optimal Gear stays disabled until a ship is selected.',
            'Buttons: the smallest buttons across the site now have readable text.',
            'Autogear: your last results now stay when you leave the page or reload.',
        ],
    },
    {
        version: '1.81.1',
        date: '2026-10-20',
        changes: [
            'Autogear: buffer and offensive supporters now keep the Boost bonus with 5+ pieces.',
            'Autogear: corrosion debuffers now count Decimation per complete 2-piece set, not per piece.',
            'Autogear: suggestions are now more consistent when you run the same ship again.',
            'Autogear: the gear a ship already wears is now always a candidate.',
            'Autogear: runs with hard requirements it cannot meet now finish faster.',
            'Autogear: optimizing no longer stalls when you switch to another browser tab.',
            'Autogear: unmet hard requirements now get the build that comes closest to them.',
            'Autogear: optimizing with implants now runs about three times faster.',
            'Autogear: stat priorities no longer hide implants your role would pick.',
            'Pages that fail to load now show a reload button instead of looping.',
        ],
    },
    {
        version: '1.81.0',
        date: '2026-10-20',
        changes: [
            'Arcade: the leaderboard now shows which ship each best score used.',
            'Arcade: pilots without a fleet now fly and duel any ship, bare.',
            'Arcade: guests can now join the leaderboard without an account.',
            'Ship leaderboard: the second-place trophy and score bar now read as silver.',
            'Arcade: ducking now drops your ship into the track, throwing sparks.',
            'Arcade: crashing plays one of three retro game-over sounds.',
            'Arcade: duels replay turn by turn with hit numbers and charged skills.',
            "Arcade: duels show each ship's shield, buffs and debuffs as they change.",
            'Privacy: page, click and error usage tracking added; opt out on Profile.',
        ],
    },
    {
        version: '1.80.0',
        date: '2026-10-19',
        changes: [
            'Arcade: choose a ship from your fleet to fly.',
            'Arcade: duel geared ships from your hangar at random checkpoints.',
            'Arcade: your ships now appear as their official 3D models.',
            'Arcade: play the synthwave soundtrack while you fly, toggle with M.',
            'Arcade: polish, with new effects, smoother flying and faster late runs.',
        ],
    },
    {
        version: '1.79.0',
        date: '2026-10-18',
        changes: [
            'Arcade: fly the synthwave fighter in a new lane-runner mini game.',
            'Arcade: submit your best score to a new global leaderboard.',
        ],
    },
    {
        version: '1.78.1',
        date: '2026-10-17',
        changes: ['4 combat simulator fixes.'],
    },
    {
        version: '1.78.0',
        date: '2026-10-17',
        changes: [
            'Autogear: uncommon Arcane Siege now scores at 6%, matching the implant.',
            '8 combat simulator fixes.',
        ],
    },
    {
        version: '1.77.0',
        date: '2026-10-16',
        changes: [
            'Bounty Credits calculator: compare bounty levels for credits, including background battles.',
            '22 combat simulator fixes.',
        ],
    },
    {
        version: '1.76.1',
        date: '2026-10-14',
        changes: [
            'Ability editor: HP buffs and modifiers removed, since max HP never changes mid-fight.',
            'DPS calculator: Out. DoT and Inc. DoT buffs now multiply together.',
            'DPS calculator: DoT ticks, bombs and detonations no longer get affinity bonuses.',
            '4 combat simulator fixes.',
        ],
    },
    {
        version: '1.76.0',
        date: '2026-10-13',
        changes: [
            'Autogear: crit damage reduction now scores defenders at its true value.',
            'Defense calculator: incoming damage reduction now caps at 70% like in game.',
            'Autogear: fleet buffs on the same stat now add instead of multiplying.',
            'DPS calculator: a picked Repair Over Time now heals only from its applying ship.',
            'Healing and DPS calculators: enemies now take penetration and hacking from picked ships.',
            'Damage deconstruction: incoming damage modifiers now cap at -70%.',
            'DPS calculator: penetration and DoT buffs picked on team ships now boost your ship.',
            'DPS calculator: picked Out. Detonation Damage Up buffs now apply.',
            "DPS calculator: secondary and conditional damage now use the target's current defence.",
            'Skill editor: an ability with only stat-scaled damage now hits its target.',
            "Defense calculator: a ship's own skill buffs no longer count twice when they fire.",
            '23 combat simulator fixes.',
        ],
    },
    {
        version: '1.75.3',
        date: '2026-10-09',
        changes: [
            '10 combat simulator fixes.',
            'Ships: "Copy as image" on ship cards works again.',
        ],
    },
    {
        version: '1.75.2',
        date: '2026-10-09',
        changes: ['57 combat simulator fixes.'],
    },
    {
        version: '1.75.1',
        date: '2026-10-07',
        changes: [
            '37 combat simulator fixes.',
            "DPS calculator: Snakeroot's passive now fires on every 4th DoT stack inflicted.",
            "DPS calculator: Valkyrie's Echoing Burst no longer gathers her own applying hit.",
        ],
    },
    {
        version: '1.75.0',
        date: '2026-10-06',
        changes: [
            '94 combat simulator fixes.',
            "DPS calculator: Bayah's passive now fires each turn against a debuffed enemy.",
            'DPS calculator: Anjian, Rys, Sha Xing and Shashou passives now fire every turn.',
            "DPS calculator: Snakeroot's passive now scales with every damage-over-time stack.",
            'DPS calculator: your enemy-debuff picks no longer land on your own ship.',
            'DPS calculator: Valiant, Sustainer and Thresh now count each stack of their buffs.',
        ],
    },
    {
        version: '1.74.0',
        date: '2026-10-04',
        changes: [
            "DPS calculator: Nuqtu's bonus charges now need three or more enemy buffs set.",
            "Healing calculator: Oleander's active now repairs more for each debuffed enemy.",
            "Healing calculator: Meatshield's charged skill now repairs per debuff on herself.",
            'Healing calculator: Sefuba and Tithonus purges now strip every enemy their skills hit.',
            'DPS calculator: crit-gated buffs like Crit Power Up II now need a real crit.',
            '34 combat simulator fixes.',
        ],
    },
    {
        version: '1.73.0',
        date: '2026-10-03',
        changes: [
            "Ships: signed-out players' ships now always use the latest skill text.",
            'Ship skills: skill text and numbers now match the official catalogue.',
            '28 combat simulator fixes.',
        ],
    },
    {
        version: '1.72.0',
        date: '2026-10-02',
        changes: [
            'Ship data: base stats and refit bonuses now match the official catalogue.',
            'Ship data: Enforcer, Orel and Yazid now have their correct roles.',
            'Ship data: Suku and Yuyan now have their correct affinities.',
            'Ship data: Mender and Yin Jian now show their own portraits.',
            '15 combat simulator fixes.',
            'DPS calculator and Effect Index: Security Down III is now available as a debuff.',
        ],
    },
    {
        version: '1.71.0',
        date: '2026-10-01',
        changes: [
            'Combat simulator: a weaker debuff no longer overrides or rolls against a stronger one.',
            "Combat simulator: Block Debuff no longer triggers resist reactions like Prophet's, Vindicator's or Lockdown's.",
            'Combat simulator: Prophet gains stacking shield penetration whenever an ally resists.',
            'Combat simulator: Provider now strikes each enemy another ally inflicts a debuff on.',
            'Combat simulator: skills triggered by "an ally" now also trigger on the ship itself.',
            'Combat simulator: Grif now hits every enemy whose debuff gets cleansed.',
            "AI assistants: can now read one simulated battle's full turn-by-turn log.",
            "AI assistants: battle simulations now list each fight's winner and length.",
            'AI assistants: battle simulations now run 20 fights by default.',
            'AI assistants: one battle simulation now runs at most 50 fights.',
            'AI assistants: stat sweeps now take up to 10 steps plus your current value.',
            'Combat simulator: start- and end-of-round effects now resolve in turn order across teams.',
            'Combat simulator: Shashou now gains Stealth whenever he damages a Debuffer or Supporter.',
            'Combat simulator: start-of-combat effects like Cloaking now land before start-of-round ones.',
            'Combat simulator: enemy "if an enemy has" passives, like Graphite\'s, now check your team.',
            "Combat simulator: applied debuffs like Provoke no longer trigger 'inflict' passives.",
            'Combat simulator: Yuyan now gains Stealth only from debuffs she applies.',
        ],
    },
    {
        version: '1.70.0',
        date: '2026-09-29',
        changes: [
            'AI assistants: connect Claude or another MCP app to read your fleet.',
            'AI assistants: your assistant can now run battles and stat sweeps.',
            'Gear inventory: very large inventories now load every piece after a damaged one.',
            'Profile: Buffer ship rankings now include their Supporter engineering bonuses.',
        ],
    },
    {
        version: '1.69.1',
        date: '2026-09-28',
        changes: [
            'Autogear: even a Custom formula built from scratch can now be shared.',
            'Autogear: builds using Crit Multiplier can now be shared with the community.',
            'Loadouts: Equip Team now equips gear on every ship in the team.',
            'Gear analysis: Repair and Boost set pieces are no longer flagged as off-set.',
            'Ship inventory: a ship saved without an affinity no longer disappears on load.',
            'Ships: signed-out ships with outdated saved data no longer break cards.',
            'Ship inventory: an unrecognised faction now shows its raw name in filters.',
            'Gear: pieces with outdated saved slot, set or rarity data now load safely.',
        ],
    },
    {
        version: '1.69.0',
        date: '2026-09-24',
        changes: [
            'Autogear: flags ships that score off a stat their role ignores.',
            'Autogear: flagged ships show their real equation where their role can use it.',
            "Autogear: apply a ship's derived equation to its role in one click.",
            'Autogear: shows when an equation is applied, with a stop control.',
            'Autogear: an applied equation can now be edited and restored.',
            'Autogear: custom formula rows can now weight a stat by other stats.',
            'Autogear: custom formulas started from a role can now be shared.',
            'Ship Details: no longer crashes opening a geared ship with a sub-role.',
            'Autogear: new Crit Multiplier stat for priorities, bonuses and custom formulas.',
            'Autogear: results now show output from the formula the ship was scored on.',
            'Autogear: Equip All now keeps suggested gear when implants are also suggested.',
            "Autogear: Reset now restores the ship's own role instead of Attacker.",
        ],
    },
    {
        version: '1.68.0',
        date: '2026-09-16',
        changes: [
            'Combat simulator: place any unit in the game, at R0 or fully refitted.',
            'Combat simulator: save setups, copy a board to the other side, and tweak a ship for one run.',
            'Combat simulator: pin a baseline, repeat it over up to 1,000 seeds, and compare the results.',
            'Combat simulator: sweep one stat across a range and chart the result.',
            'Combat simulator: passives now switch off while a ship is stasised or disabled.',
            'Combat simulator: 4 fixes to what reduces Stasis and for how long.',
            'Combat simulator: Zenith reworked — self-shield, damage per shielded ally, full charge strip.',
            'Restore: restoring a backup while signed in no longer deletes your cloud gear and ships.',
            'Cloud sync: 12 fixes so gear, implants and stats survive backups, restores and sign-in.',
            'Autogear, import and recruitment: 4 smaller fixes.',
            'Ability editor: a charge removal can now empty an enemy pool outright.',
        ],
    },
    {
        version: '1.67.0',
        date: '2026-09-10',
        changes: [
            'Autogear: a new Custom mode builds a role from the stats you pick.',
            'Autogear: a new Direct Damage stat, and Effective HP now works as a bonus.',
            'Autogear: stat priority rows no longer carry reorder arrows.',
            'Game Basics: a new page explaining stats, roles, affinities and targeting.',
            'Game Basics: an interactive board shows which ships each targeting rule hits.',
            'Documentation: the debuff landing formula now names the affinity hacking swing.',
            'Upgrade analysis: a new coverage grid shows farming priority by role and slot.',
            'Upgrade analysis: priority now compares against a typical good piece, not the best.',
            'Upgrade analysis: coverage grid preferences are now kept per account.',
            'Ship inventory: your list or image view choice now survives a reload.',
            'Factions: Tianchao is now called Tianchen, matching the game.',
            'Skill cards: targeting descriptions now say which row a skill hits.',
            'Skill editor: the named-status field now accepts multi-word names.',
            'Combat simulator: roughly two dozen engine fixes across repairs, buffs, Protection and damage over time.',
        ],
    },
    {
        version: '1.66.0',
        date: '2026-08-29',
        changes: [
            "Defense calculator reworked. It now runs the real combat engine using each ship's own skills, so shields, Barrier, self-repair and conditional buffs all behave the way they do in a fight. The headline figures are now ROUNDS SURVIVED and DAMAGE ABSORBED. Theoretical EHP no longer counts a kit buff whose condition it cannot confirm is met, and the card names what it left out and why. Ships that declare they start combat fully charged now actually do, and the ship card gained Charge Count and Start Charged controls. Arriving from a ship page link fills in that ship's own skill buffs, negative HP, Defense or Security are rejected, and renaming a configuration no longer re-runs the simulation for every ship on the page.",
            "DPS calculator now runs the full combat engine against a real enemy ship. You can pick an actual ship as the target — filling in its stats and skills — or set them by hand, and it takes its own turns. Ships whose damage comes from a shield or repair-leech basis, or whose skills are gated on their own health, finally contribute. Buffed stats and the round chart are read from the live simulation, and the round chart's team figure now covers your whole team with the allies' own share shown beside it.",
            "Healing calculator now fights a real, positioned enemy team. Your healer, the ship it is keeping alive, your team ships and every enemy pick the slot they fight from, repairs follow your healer's real support pattern, and enemies use their own targeting. A new Healing by ally table shows effective healing and over-repair for every ship a repair actually landed on. You can also remove every enemy to see your healer's pure output.",
            'Community recommendations are now a browsable list. Every build shared for a ship is shown with a one-line summary, sorted top rated or newest, with builds tagged for the ultimate implant you have equipped sorted to the top. Expand a build and press “Apply to autogear” to copy its role, stat priorities, gear sets, stat bonuses, fleet buffs and implant settings into your configuration — you are asked to confirm before anything you already set up is overwritten.',
            'Shared builds now carry your whole build. On top of the role, stat priorities, stat bonuses and gear sets they already carried, they now include your fleet buffs, whether implants are optimized, and which implant types you excluded. Your personal settings stay private — algorithm choice, ignore equipped, ignore unleveled, use upgraded stats, complete sets, calibration options and arena modifiers are never published — and the share form shows you exactly what is about to go out. Builds shared in the older, thinner format are no longer silently dropped from the list.',
            'Autogear: a new “Assume all gear is calibrated” option scores every calibration-eligible piece (5-6 star, level 16) as if it were calibrated to the ship you are gearing, so a promising uncalibrated piece is no longer ranked below what it will actually be worth.',
            "Autogear fixes: the Genetic algorithm now honours “Use upgraded stats” when it ranks gear, re-running the optimizer after changing what gear is worth no longer reuses the previous run's scores, and defence/crit priority weighting was corrected.",
            "Ship data refresh: Fuying and Prophet join the roster, and Zosimos's reworked skills are in.",
            'Skill editor: an effect now only offers targets that make sense for it — a Buff can no longer be pointed at enemies, and a Damage or Debuff effect is no longer offered your own allies. A passive that inflicts a Damage over Time effect or a debuff from a trigger that names no enemy is now flagged, since nothing can land in that case.',
            'Recruitment calculator: Centurion beacons.',
            'JSON diff calculator: an equipment change whose gear piece has no name no longer shows as “undefined ★ undefined”.',
            'Combat simulator and calculators: a large correctness pass on the shared combat engine — roughly 60 fixes spanning skill parsing and targeting, buff and debuff stacking, repairs and leech, shields and Barrier, damage over time, Protection, multi-hit attacks, bombs, retaliations, battle end conditions, and the combat log. Individually most of these are deep engine details, but together they mean the numbers across the simulator and every calculator line up far more closely with what actually happens in game.',
        ],
    },
    {
        version: '1.65.0',
        date: '2026-07-30',
        changes: [
            'Autogear: each selected ship now has up and down arrows to change the order gear is assigned in (the first ship gets first pick). If the selection came from a saved team, the new order is saved back to that team automatically — adding, removing or swapping a ship ends that link, so only the order is ever saved this way.',
            'Autogear: you can now save a multi-ship selection as a named team and load it back later — each ship returns with the role and stat priorities you already saved for it. The Add Team dialog can also build a selection from one of your saved encounters, ordered by the turn order you set in the formation.',
            'Combat simulator: added further skill support, engine tweaks, and more.',
        ],
    },
    {
        version: '1.64.0',
        date: '2026-06-19',
        changes: [
            'Simulator page (EXPERIMENTAL): new in progress combat simulator, with positioning, per round damage etc. More to come.',
            'Added squad leader page.',
            'Added targeting and pattern rules to ships.',
        ],
    },
    {
        version: '1.63.0',
        date: '2026-05-27',
        changes: [
            'DPS Calculator upgrades: team support ships (up to 4) contribute skill buffs and debuffs; buffs track active rounds with hover details; hacking/security stats model debuff landing probability; affinity scales hacking; corrosion DoT capped at 5000/1%/stack/round.',
            'Calculator pages auto-fill buff and debuff pickers from the selected ship\'s skill text, with a "skill" badge on pre-populated entries.',
            'Lore page audio reader — play ship bios and world lore via text-to-speech with a Play All option. Best in Edge.',
            'Autogear: implant type tweaks consolidated into a single Require / Exclude picker.',
            'Added proper 404 page',
        ],
    },
    {
        version: '1.62.0',
        date: '2026-05-19',
        changes: [
            'Calculator upgrades: buff pickers across DPS, Defense, Healing, and Speed; affinity modifiers and per-ship buffs (DPS); Security stat and Effective HP chart (Defense); charged heals and HoT simulation (Healing); Chrono Reaver ship selector with skill auto-fill.',
            'Ship Lore direct links; gear set dropdowns sorted alphabetically.',
        ],
    },
    {
        version: '1.61.0',
        date: '2026-05-13',
        changes: [
            'Added Engineering Optimizer — optimize your engineering spend to maximize the stats of your starred ships.',
            'Added Autogear All and Select All buttons — queue multiple ships for autogear at once from the starred ship alerts panel and the Suggested Next Autogear panel.',
            'Ship skills are now shown on the Ship Details page. The DPS Calculator auto-fills skill damage multipliers and detects "Start Charged" from your selected ship\'s skill data.',
            'DPS Calculator buff system upgraded — Attacker Buffs and Enemy Buffs / Debuffs are now picked from the full game buff list with automatic parsing, stack support, and defense penetration / DoT modifier calculations.',
        ],
    },
    {
        version: '1.60.0',
        date: '2026-05-07',
        changes: [
            "Gear Wishlist — track gear you're farming with flexible filters: slot, stars, rarity, set bonus, main stat, and substats.",
            'Import summary highlights wishlist hits in place of notable gear when matches are found',
            'Fixed several cloud sync and IndexedDB reliability issues',
        ],
    },
    {
        version: '1.59.0',
        date: '2026-05-04',
        changes: [
            'Updated profile page with a bunch of data management features. Disable cloud sync, clear cloud data. Moved backup/restore into profile.',
            'Added ship selection to calculator pages to quickly set own ships. ',
        ],
    },
    {
        version: '1.58.0',
        date: '2026-05-02',
        changes: [
            'Added Exclude implant types to autogear settings — users can now prevent specific implant types (e.g. Bulwark) from being used in autogear runs',
            'Added Buffs to autogear settings — users can now specify external stat buffs per ship in the autogear optimisation',
            'Added import summary to game import modal — shows the number of ships, gear, and implants imported',
        ],
    },
    {
        version: '1.57.0',
        date: '2026-04-27',
        changes: [
            'Added "Find Gear Upgrades" button to autogear results — navigates to Upgrade Analysis with ship, role, and stat priorities pre-filled and analysis auto-started',
            'Updated gear edit form to streamline upgrading gear.',
        ],
    },
    {
        version: '1.56.0',
        date: '2026-04-25',
        changes: [
            'Autogear settings redesigned — pick a role, then add stat priorities, set requirements, or stat bonuses via the new "Your tweaks" picker',
            'Reorder tweaks with up/down chevrons — order matters, higher tweaks weigh more',
            'Six rarely-changed filters tucked into an "Advanced options" accordion; "Ignore equipped" now defaults off',
            'Game data import validates with a schema and caps file size at 30 MB',
            'Sign-in modal redesigned — split-pane layout with a branded left panel and a tighter form on the right',
        ],
    },
    {
        version: '1.55.0',
        date: '2026-04-24',
        changes: [
            'Alt accounts — manage up to 5 additional game-account profiles under your login, each with its own ships, gear, engineering, loadouts, and optional public profile',
            'Switch profiles from the sidebar: click your profile picture to open the switcher dropdown',
            'Create, rename, and delete alts from the Profile page',
            'Drag and drop a game export JSON onto the Import button to import it — no file picker needed',
        ],
    },
    {
        version: '1.54.0',
        date: '2026-04-23',
        changes: [
            '"Use upgraded stats" auto-runs the upgrade simulation and considers unleveled gear at its simulated level-16 stats',
            'Autogear search space widened on large inventories for better results',
            'Many more implants in the autogear pool — especially majors, which were nearly excluded before',
            'Complete Sets option no longer zeroes out good layouts — now penalizes orphan pieces instead of incomplete sets',
            'Tutorial covers starring ships and Hard Requirements',
            'Fixed anonymous-user autogear console error',
        ],
    },
    {
        version: '1.53.1',
        date: '2026-04-20',
        changes: [
            'Fixed new email signups failing with "Database error saving new user"',
            'Fixed "Delete Local Storage" not actually clearing gear and implants',
            "Fixed signing out leaving the previous account's ships, gear, and stats visible",
        ],
    },
    {
        version: '1.53.0',
        date: '2026-04-18',
        changes: [
            'Stat priorities can now be flagged as Hard Requirements — the autogear optimizer retries up to 5 times to meet them, and shows the closest-miss with needed-vs-got if no feasible combo exists',
        ],
    },
    {
        version: '1.52.0',
        date: '2026-04-14',
        changes: [
            'Star your important ships to mark them as "always geared" — a persistent alert panel appears when starred ships have empty gear or implant slots',
            'After equipping autogear suggestions, a "Suggested Next Autogear" list shows donor ships that lost gear and starred ships needing attention — click to select them as the next autogear target',
            'Star toggle available on ship cards and autogear gear suggestions',
            'Alert panel is minimizable and stacks above the joke corner',
        ],
    },
    {
        version: '1.51.0',
        date: '2026-04-11',
        changes: [
            'Expanded DPS calculator with multi-round simulation — compare burst vs ramping ships over configurable combat rounds',
            'Added active/charged skill cycle with charge count support',
            'Added DoT support: corrosion, inferno, and bombs with configurable tiers, stacks, and duration',
            'New round-by-round cumulative damage chart with per-source tooltip breakdown',
        ],
    },
    {
        version: '1.50.0',
        date: '2026-03-31',
        changes: [
            'Loadout cards now have an Expand button that opens a modal showing full gear details and calculated stats',
            'Added Edit button to individual and team loadouts — opens the form pre-filled with the current name and ship for quick updates',
            'Added per-ship Equip button on team loadout cards to equip individual ships without equipping the whole team',
            'Fixed loadout equipping — gear assignments are now atomic (previously, rapid individual equip calls could race and overwrite each other)',
            'Gear conflict warning when equipping a loadout — a confirmation dialog lists which gear will be unequipped from other ships before proceeding',
            'New "Save as loadout" action in the ship card dropdown menu — quickly snapshot a ship\'s current gear as a named loadout',
            'Expanded loadout modal now shows full stat totals (base + gear + engineering + refits + implants)',
            'Stale gear detection — loadout cards show a warning when gear pieces no longer exist in inventory',
        ],
    },
    {
        version: '1.49.0',
        date: '2026-03-29',
        changes: [
            'Statistics charts now show rarity color-coded stacked bars — see the breakdown by rarity across gear sets, main stats, star levels, level distribution, gear slots, implant types, and implant set bonuses',
            'Refits by Rarity chart on the Ships tab is now color-coded by rarity',
            'Fixed labels across all statistics tabs — ship roles, factions, gear sets, gear slots, main stats, and implant set bonuses now display proper names instead of internal keys',
        ],
    },
    {
        version: '1.48.0',
        date: '2026-03-26',
        changes: [
            'Added monthly statistics snapshots — your stats are automatically saved each month so you can track your progression over time',
            'Compare with previous months via the dropdown on the Statistics page. Metric cards show delta indicators and charts display side-by-side grouped bars',
            'Added "Total Tokens Spent" card to the Engineering statistics tab',
            'Implant set bonus charts (minor, major, ultimate) now support snapshot comparison',
        ],
    },
    {
        version: '1.47.0',
        date: '2026-03-24',
        changes: [
            'Added Synthwave theme — toggle it from the sidebar (sparkles icon). Features neon glowing buttons, chrome metallic headers, CRT scanlines, synthwave background, gradient cards/modals, chromatic aberration on ship images, and more.',
            'Synthwave theme includes Orbitron and Exo 2 fonts for a retro-futuristic feel',
            'VHS static glitch transition when switching themes',
            'Added synthwave soundtrack with play/pause control in the sidebar',
            'Theme preference saved locally and persists across sessions',
        ],
    },
    {
        version: '1.46.0',
        date: '2026-03-19',
        changes: [
            'Added Lore page with two tabs: Ship Bios (149 ships with searchable bios, quotes, and authors) and World Lore (30 articles from starborne.com)',
            'Ship database cards now have a dropdown menu with compare, leaderboard, add to fleet, and read bio actions',
            'Ship bios replaced with official data from the developers, including character quotes and authors',
            'Cross-tab search on the lore page — search results from the other tab appear below with a section header',
            'Added help text to hit deconstruction calculator explaining defender buff sign conventions',
            'Reorganized sidebar: Ships, Lore, Implants, and Effects grouped under Database',
        ],
    },
    {
        version: '1.45.0',
        date: '2026-03-16',
        changes: [
            'Added arena season modifiers. Admins can create seasons with stackable stat modifier rules (filtered by faction, rarity, or role). Users can enable "Apply arena modifiers" in autogear settings to have the algorithm account for active arena season buffs when scoring gear.',
            'Autogear results show a 3rd column for stats and simulation with arena modifiers applied when enabled.',
        ],
    },
    {
        version: '1.44.0',
        date: '2026-03-15',
        changes: [
            'Added multiplier mode to autogear stat bonuses. Multiplier mode scales the role score by the stat value, useful for builds that want a stat to scale proportionally with the role (e.g., hacking on an attacker).',
            'Added click-to-copy on ship database skill buttons',
        ],
    },
    {
        version: '1.43.0',
        date: '2026-03-01',
        changes: [
            'Added video/image showcase to ship details page',
            'Added visual improvements to encounter pages',
            'Separated engineering and scoring roles in preview upgrade',
            'Fixed autogear lock button showing on gear already belonging to the ship being optimized',
            'Fixed overwriting existing stat priority instead of adding duplicates',
        ],
    },
    {
        version: '1.42.0',
        date: '2026-02-25',
        changes: [
            'Added Chrono Reaver calculator page',
            'Added charge skill charge to skill tooltip',
            'Added gear sorting by stat type to gear inventory',
            'Added ship sorting based on ship power to ship inventory',
        ],
    },
    {
        version: '1.41.0',
        date: '2026-02-21',
        changes: [
            "Added lock icon to already equipped gear pieces in autogear results. Clicking it will lock the gear to the ship it's equipped on and re-run autogear.",
        ],
    },
    {
        version: '1.40.0',
        date: '2026-02-17',
        changes: ['Added tutorials. Will be populated over time.'],
    },
    {
        version: '1.39.0',
        date: '2026-02-11',
        changes: [
            'Added video to ship cards. Will populate these gradually over time.',
            'Changed ship index page to use bigger images and collapsed stats.',
        ],
    },
    {
        version: '1.38.1',
        date: '2026-02-03',
        changes: [
            'Fixed a bug with asphodel/tormenter r2 crit rate',
            'Added some more useful numbers in the engineering preview',
        ],
    },
    {
        version: '1.38.0',
        date: '2026-01-27',
        changes: [
            'Added ship comparison panel to ship inventory and ship index page',
            'Added engineering preview tab to engineering stats page',
        ],
    },
    {
        version: '1.37.0',
        date: '2026-01-25',
        changes: [
            'Removed AI recommendations',
            'Added community recommendations',
            'Added share recommendation form',
        ],
    },
    {
        version: '1.36.0',
        date: '2026-01-21',
        changes: [
            'Added gear expand button in ship details page',
            'Added ship copy image to clipboard button in ship card',
            'Added buffs, skill multiplier to DPS calculator',
        ],
    },
    {
        version: '1.35.0',
        date: '2026-01-10',
        changes: [
            'Added critcal damage reduction to autogear',
            'Added hardened gear set',
            'Added gear main/sub stat filters to gear inventory',
        ],
    },
    {
        version: '1.34.0',
        date: '2026-01-07',
        changes: [
            'Added ship specific gear upgrade suggestions. PROTIP: Select a role to accompany a ship, as it takes quite a bit longer to compute with a ship.',
            'Added shortcut to ship details from autogear for quick swapping of implants.',
            'Fixed an issue with tooltips in offcanvases and modals.',
        ],
    },
    {
        version: '1.33.1',
        date: '2026-01-02',
        changes: ['MASSIVE AUTOGEAR PERFORMANCE OPTIMIZATION, insert wine glass emoji here'],
    },
    {
        version: '1.33.0',
        date: '2025-12-24',
        changes: ['Added defensive security debuffer role'],
    },
    {
        version: '1.32.0',
        date: '2025-12-21',
        changes: ['Added Speed calculator page'],
    },
    {
        version: '1.31.0',
        date: '2025-12-19',
        changes: [
            'Added Arcane Siege calculations to autogear',
            'Added gear set filter to upgrade analysis',
        ],
    },
    {
        version: '1.30.0',
        date: '2025-12-18',
        changes: ['Added CODE GUARD / CIPHER LINK calculations to the system'],
    },
    {
        version: '1.29.0',
        date: '2025-12-17',
        changes: ['Added role and stat filters to gear upgrade analysis'],
    },
    {
        version: '1.28.0',
        date: '2025-12-13',
        changes: ['Added calibration calculator'],
    },
    {
        version: '1.27.0',
        date: '2025-12-09',
        changes: ['Added profile page for logged in users'],
    },
    {
        version: '1.26.0',
        date: '2025-12-06',
        changes: [
            'Added bomb damage to debuffer stats',
            'Added implant testing/quick swap in the simulation page',
        ],
    },
    {
        version: '1.25.1',
        date: '2025-12-02',
        changes: [
            'Added AND mode to recruitment calculator',
            'Added affinity adjustments to recruitment calculator',
        ],
    },
    {
        version: '1.25.0',
        date: '2025-12-01',
        changes: ['Added recruitment calculator'],
    },
    {
        version: '1.24.1',
        date: '2025-11-21',
        changes: ['Added engineering points ranking to the engineering stats page'],
    },
    {
        version: '1.24.0',
        date: '2025-11-20',
        changes: [
            'Added statistics page',
            'Added edit button to gear in the gear upgrade analysis for easy update after upgrade in game.',
        ],
    },
    {
        version: '1.23.0',
        date: '2025-11-07',
        changes: ['Added effect index page'],
    },
    {
        version: '1.22.0',
        date: '2025-11-03',
        changes: ['Added optimize implants option to autogear'],
    },
    {
        version: '1.21.2',
        date: '2025-10-17',
        changes: [
            'Increased simulation count for gear upgrade analysis',
            'Separated upgrade analysis into analysis and simulation',
            'Added manual gear upgrade analysis button',
        ],
    },
    {
        version: '1.21.1',
        date: '2025-10-16',
        changes: ['Added max level filter to gear upgrade analysis'],
    },
    {
        version: '1.21.0',
        date: '2025-10-03',
        changes: ['Added AI autogear suggestions', 'Added admin tools'],
    },
    {
        version: '1.20.1',
        date: '2025-09-10',
        changes: ['Added supporter(shield) role'],
    },
    {
        version: '1.20.0',
        date: '2025-08-14',
        changes: ['Added leaderboard pages for ships, in the ship index page.'],
    },
    {
        version: '1.19.3',
        date: '2025-08-07',
        changes: [
            'Added print button to autogear page',
            'Added corrosion debuffer role',
            'Changed def pen chart to show damage increase.',
        ],
    },
    {
        version: '1.19.2',
        date: '2025-08-05',
        changes: ['Added rarity filter to upgrade analysis'],
    },
    {
        version: '1.19.1',
        date: '2025-08-05',
        changes: [
            'Fixed a bug with upgrade analysis, where percentage only set bonus stats where not taken into consideration.',
        ],
    },
    {
        version: '1.19.0',
        date: '2025-08-04',
        changes: ['Added defense penetration to DPS calculator'],
    },
    {
        version: '1.18.2',
        date: '2025-07-11',
        changes: ['Added level range and stat type filters to gear inventory.'],
    },
    {
        version: '1.18.1',
        date: '2025-07-11',
        changes: [
            'Autogear with simulated upgrades, now only takes into consideration the main stat upgrade, not the substats.',
        ],
    },
    {
        version: '1.18.0',
        date: '2025-07-10',
        changes: ['Added JSON diff calculator', 'Added optional import to cubedweb'],
    },
    {
        version: '1.17.2',
        date: '2025-07-07',
        changes: [
            'Fixed a bug with syncing to the backend when uploading a new export file.',
            'Added better notifications when importing data',
        ],
    },
    {
        version: '1.17.1',
        date: '2025-07-07',
        changes: [
            'Fixed a bug with gear upgrade analysis',
            'Fixed a bug with import, readded window refresh',
        ],
    },
    {
        version: '1.17.0',
        date: '2025-06-29',
        changes: ['Added support for autogearing multiple ships at once.'],
    },
    {
        version: '1.16.0',
        date: '2025-06-26',
        changes: [
            'Added implant slot to the ship card on the ship details page, to be able to swap implants.',
        ],
    },
    {
        version: '1.15.1',
        date: '2025-06-26',
        changes: ['Made autogear page more compact, and moved settings to a modal.'],
    },
    {
        version: '1.15.0',
        date: '2025-06-24',
        changes: [
            'Added tryToCompleteSets option to autogear. This option penalizes incomplete sets.',
            'Adjusted defender scoring to be more accurate, by reducing the number of enemies to 2, and increasing the enemy attack to 40k.',
        ],
    },
    {
        version: '1.14.1',
        date: '2025-06-23',
        changes: ['Fixed a bug with set bonus calculation of 4 piece sets'],
    },
    {
        version: '1.14.0',
        date: '2025-06-22',
        changes: [
            'Added crit 100% to Asphodel and Tormenter import',
            'Added hard check to autogear stat priorities',
            'Fixed a bug with offcanvas z-index',
        ],
    },
    {
        version: '1.13.1',
        date: '2025-06-21',
        changes: ['Improved autogear performance'],
    },
    {
        version: '1.13.0',
        date: '2025-06-17',
        changes: ['Added persistent autogear config per ship'],
    },
    {
        version: '1.12.1',
        date: '2025-06-17',
        changes: ['Added total upgrade cost to upgraded gear cards and gear suggestions'],
    },
    {
        version: '1.12.0',
        date: '2025-06-16',
        changes: [
            'Added gear slot tabs to gear analysis, so you can see the upgrades with the best probability of improving the role score for each slot, for each role.',
        ],
    },
    {
        version: '1.11.0',
        date: '2025-06-16',
        changes: [
            'Added gear upgrade simulation',
            'Added possibility in autogear to use upgraded stats',
        ],
    },
    {
        version: '1.10.0',
        date: '2025-06-14',
        changes: ['Added ship image view mode'],
    },
    {
        version: '1.9.0',
        date: '2025-06-13',
        changes: ['Added Help page'],
    },
    {
        version: '1.8.1',
        date: '2025-06-11',
        changes: ['Fixed ship details page after implants rework.'],
    },
    {
        version: '1.8.0',
        date: '2025-06-11',
        changes: [
            'Added implants as gear, as a first step to autoimplants, so you can browse implants in the gear inventory. NOTE: This require a re-import of your data.',
        ],
    },
    {
        version: '1.7.2',
        date: '2025-06-08',
        changes: ['Added high security defender role', 'Roles are now persisted between imports'],
    },
    {
        version: '1.7.1',
        date: '2025-06-07',
        changes: [
            'Fixed a bug with offensive debuffer score calculation',
            'Moved ship data to indexedDB',
            'Fixed a bug with equipping gear already equipped, not always unequipping from other ships',
        ],
    },
    {
        version: '1.7.0',
        date: '2025-06-07',
        changes: ['Added stat bonuses to autogear settings'],
    },
    {
        version: '1.6.0',
        date: '2025-06-07',
        changes: [
            'Added IndexedDB for gear inventory, to support HUGE inventories',
            'Add sorting ships by specific stats',
        ],
    },
    {
        version: '1.5.0',
        date: '2025-06-06',
        changes: [
            'Added defense penetration to attacker autogear calculation',
            'Added search by equipped ship to gear inventory',
        ],
    },
    {
        version: '1.4.1',
        date: '2025-06-06',
        changes: [
            'Fixed a bug with implant import',
            'Fixed a bug with ship import',
            'Fixed a bug with inventory import',
        ],
    },
    {
        version: '1.4.0',
        date: '2025-06-03',
        changes: ['Added bomber debuffer role'],
    },
    {
        version: '1.3.1',
        date: '2025-06-02',
        changes: [
            'Smoothed out inventory loading',
            'Fixed an issue where import was stalling',
            'Lock state is now saved between imports',
        ],
    },
    {
        version: '1.3.0',
        date: '2025-05-31',
        changes: [
            'Added lock ship equipment in Autogear page',
            'Adjusted debuffer score to be more accurate',
            'Added defensive debuffer role',
        ],
    },
    {
        version: '1.2.0',
        date: '2025-05-31',
        changes: [
            'Added set bonus stats to gear piece display',
            'Added set bonus stats to gear upgrade analysis',
            'Added autofocus to searchbars in gear and ship filters.',
            'Added better sorting to ship selector, and autofocus on searchbar',
            'Revamped gear upgrade analysis, shows better recommendations, and shows more pieces.',
            'Added ignore unleveled gear option to autogear',
        ],
    },
    {
        version: '1.1.0',
        date: '2025-05-31',
        changes: [
            'Adjusted autogear algorithm to be scalable to inventory size',
            'Simplified autogear filtering',
            'Removed numerous loads from db, relying on optimistic updates instead. Page refresh fetches all data again.',
        ],
    },
    {
        version: '1.0.3',
        date: '2025-05-30',
        changes: ['Fixed an issue with ship lock states'],
    },
    {
        version: '1.0.2',
        date: '2025-05-30',
        changes: [
            'Added search to gear and ship inventories',
            'Added pagination to gear and ship inventories',
        ],
    },
    {
        version: '1.0.1',
        date: '2025-05-30',
        changes: ['Added gear batchloading', 'Added Piercer gear bonus'],
    },
    {
        version: '1.0.0',
        date: '2025-05-29',
        changes: ['Supabase backend', 'Import GAME DATA!'],
    },
    {
        version: '0.26.0',
        date: '2025-04-09',
        changes: ['Added implant database page'],
    },
    {
        version: '0.25.0',
        date: '2025-04-07',
        changes: ['Added shared encounters page'],
    },
    {
        version: '0.24.2',
        date: '2025-03-28',
        changes: ['Added buffs data', 'Added buff/debuff tooltip'],
    },
    {
        version: '0.24.1',
        date: '2025-03-28',
        changes: ['Better handling of corrupted ship data'],
    },
    {
        version: '0.24.0',
        date: '2025-03-26',
        changes: ['Added healing calculator', 'Added hit deconstruction calculator'],
    },
    {
        version: '0.23.0',
        date: '2025-03-18',
        changes: [
            'Added navigation levels',
            'Added DPS calculator',
            'Added Effective HP calculator',
        ],
    },
    {
        version: '0.22.0',
        date: '2025-03-03',
        changes: [
            'Added shield and hp regen(heal on hit) stats',
            'Redid defender calculations to be more accurate, by increasing the number and strength of enemies in the simulation. Defender score is now based on how many rounds survived, rather than effective hp. This is done to be able to calculate the effect of shield set, and healing on hit on some ships.',
            "Units such as Heliodor and Cultivator can be reimported or for Isha added as a refit value to reflect the healing on hit into calculations. I've called this new stat HP Regen.",
        ],
    },
    {
        version: '0.21.0',
        date: '2025-02-27',
        changes: ['Added gear set priority form to the autogear settings page'],
    },
    {
        version: '0.20.1',
        date: '2025-02-26',
        changes: ['Added quick add to ship index page'],
    },
    {
        version: '0.20.0',
        date: '2025-02-25',
        changes: ['Added ship index page', 'Added some spice to the styling'],
    },
    {
        version: '0.19.0',
        date: '2025-01-28',
        changes: [
            'Added gear/implant swapping in simulation page',
            'Added collapsible implant/refit forms, with better mobile support',
        ],
    },
    {
        version: '0.18.2',
        date: '2025-01-28',
        changes: ['Ship dropdown menu with some nice shortcuts'],
    },
    {
        version: '0.18.1',
        date: '2025-01-26',
        changes: ['Added possibility to delete account from home page'],
    },
    {
        version: '0.18.0',
        date: '2025-01-26',
        changes: ['Added login', 'Added firebase storage', 'Styling & performance tweaks'],
    },
    {
        version: '0.17.0',
        date: '2025-01-21',
        changes: ['Added gear upgrade analysis', 'Fixed a bug with gear/ship link'],
    },
    {
        version: '0.16.4',
        date: '2025-01-15',
        changes: [
            'Added persistent filters/sorting on gear and ship inventories',
            'Upgrade suggestion tweaks',
        ],
    },
    {
        version: '0.16.3',
        date: '2025-01-13',
        changes: [
            'Added upgrade suggestions',
            'Added max limit to predefined modes secondary requirements',
        ],
    },
    {
        version: '0.16.2',
        date: '2025-01-10',
        changes: ['Added secondary requirements to autogear'],
    },
    {
        version: '0.16.1',
        date: '2025-01-09',
        changes: [
            'Adjusted effective hp calculation to be much more accurate, thanks to Engwaraato for the new formula',
        ],
    },
    {
        version: '0.16.0',
        date: '2025-01-09',
        changes: [
            'Added backup and restore feature',
            'Added ship details page with stat breakdown, refits and implants and gear slot analysis',
            'Updated ship data with more accurate stats, and more ships',
        ],
    },
    {
        version: '0.15.1',
        date: '2025-01-07',
        changes: [
            'Adjust stat forms',
            'Added Valkyrie ship, and adjust Liberator stats',
            'Add stat breakdown for ships',
        ],
    },
    {
        version: '0.15.0',
        date: '2025-01-06',
        changes: [
            'Added encounter export as image',
            'Added encounter description',
            'further adjustments to autogear algorithm',
        ],
    },
    {
        version: '0.14.3',
        date: '2025-01-06',
        changes: [
            'Autogear algorithm now always include the gear of the selected ship in the calculations',
        ],
    },
    {
        version: '0.14.2',
        date: '2025-01-05',
        changes: ['Fixed a bug with main stat value calculation on types hacking and security'],
    },
    {
        version: '0.14.1',
        date: '2025-01-05',
        changes: [
            'Added buffer role to autogearing predefined modes, focusing on speed, boost set and lastly effective hp',
            'Added manual stat priority weights',
            'Several adjustments to autogear algorithm and simulation, focusing on debuffers and defenders',
        ],
    },
    {
        version: '0.14.0',
        date: '2025-01-03',
        changes: ['Added home page', 'Added joke corner'],
    },
    {
        version: '0.13.0',
        date: '2025-01-03',
        changes: ['Added main stat value suggestions in gear form, based on stars and level'],
    },
    {
        version: '0.12.1',
        date: '2024-12-31',
        changes: ['Adjusted gear piece display to show the ship it is equipped on'],
    },
    {
        version: '0.12.0',
        date: '2024-12-31',
        changes: ['Added ship lock state, that will lock the equipment on the ship'],
    },
    {
        version: '0.11.0',
        date: '2024-12-28',
        changes: ['Added encounter list'],
    },
    {
        version: '0.10.0',
        date: '2024-12-22',
        changes: [
            'Added shipId to gear to stop duplicated gear on ships, both for ship page and autogearing',
            'Added team loadouts',
        ],
    },
    {
        version: '0.9.1',
        date: '2024-12-21',
        changes: [
            'Reworked autogear strategies to get better results',
            'Added autogear progress indicator',
            'Adjusted autogear view',
        ],
    },
    {
        version: '0.9.0',
        date: '2024-12-20',
        changes: ['Added autogear brute force mode', 'Improved predefined modes'],
    },
    {
        version: '0.8.0',
        date: '2024-12-19',
        changes: [
            'Added autogear predefined modes',
            '- Added Attacker (max damage)',
            '- Added Defender (max HP/def combo)',
            '- Added Debuffer (270 hacking / max damage)',
            '- Added Supporter (max heal output)',
        ],
    },
    {
        version: '0.7.2',
        date: '2024-12-16',
        changes: [
            'Fixed a bug with stat exclusion',
            'Added static ship data for all ships, instead of fetching from rocky',
        ],
    },
    {
        version: '0.7.1',
        date: '2024-12-15',
        changes: ['Added stat normalization', 'Optimized gear and ship forms'],
    },
    {
        version: '0.7',
        date: '2024-12-14',
        changes: ['Added notifications'],
    },
    {
        version: '0.6',
        date: '2024-12-14',
        changes: ['Added loadouts / ship profiles'],
    },
    {
        version: '0.5',
        date: '2024-12-12',
        changes: ['Added sorting', 'Formatting improvements'],
    },
    {
        version: '0.4',
        date: '2024-12-12',
        changes: [
            'Added the rest of the gear sets',
            'Added stat labels',
            'Added autogear attack simulation section',
            'Formatting improvements',
        ],
    },
    {
        version: '0.3',
        date: '2024-12-12',
        changes: [
            'Added more filters',
            'Fixed a bug with the changelog modal',
            'Added active filter display in the gear and ship inventories',
        ],
    },
    {
        version: '0.2.1',
        date: '2024-12-11',
        changes: ['Bugfix ship form', 'Modal closes on click outside'],
    },
    {
        version: '0.2.0',
        date: '2024-03-20',
        changes: [
            'Added changelog system',
            'Improved mobile responsiveness',
            'Fixed various UI bugs',
            'Added filters',
        ],
    },
    {
        version: '0.1.0',
        date: '2024-03-15',
        changes: [
            'Initial release',
            'Ship management system',
            'Gear inventory system',
            'Auto-gear calculator',
            'Engineering stats page',
        ],
    },
];
