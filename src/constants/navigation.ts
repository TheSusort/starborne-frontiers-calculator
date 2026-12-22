export interface NavigationItem {
    path: string;
    label: string;
    children?: NavigationItem[];
    requiresAuth?: boolean;
}

/** The site's pages, as the sidebar shows them. A parent with children is a group, not a page. */
export const NAVIGATION_LINKS: NavigationItem[] = [
    { path: '/', label: 'Home' },
    { path: '/basics', label: 'Game Basics' },
    {
        path: '/manager',
        label: 'Manager',
        children: [
            { path: '/ships', label: 'Ships' },
            { path: '/gear', label: 'Gear' },
            { path: '/loadouts', label: 'Loadouts' },
            { path: '/engineering', label: 'Engineering' },
            { path: '/simulation', label: 'Simulation' },
            { path: '/autogear', label: 'Autogear' },
            { path: '/encounters', label: 'Encounters' },
            { path: '/statistics', label: 'Statistics' },
        ],
    },
    {
        path: '/calculators',
        label: 'Calculators',
        children: [
            { path: '/defense', label: 'Defense Calculator' },
            { path: '/damage', label: 'Damage Calculator' },
            { path: '/healing', label: 'Healing Calculator' },
            { path: '/damage-deconstruction', label: 'Hit Deconstruction' },
            { path: '/json-diff', label: 'JSON Diff Calculator' },
            { path: '/recruitment', label: 'Beacon Calculator' },
            { path: '/speed', label: 'Speed Calculator' },
            { path: '/chrono-reaver', label: 'Chrono Reaver' },
            { path: '/bounty-credits', label: 'Bounty Credits' },
            { path: '/rank-up', label: 'Rank-Up Calculator' },
            { path: '/simulator', label: 'Combat Simulator' },
        ],
    },
    {
        path: '/database',
        label: 'Database',
        children: [
            { path: '/ships/index', label: 'Ships' },
            { path: '/ships/lore', label: 'Lore' },
            { path: '/implants', label: 'Implants' },
            { path: '/buffs', label: 'Effects' },
            { path: '/squad-leaders', label: 'Squad Leaders' },
        ],
    },
    { path: '/shared-encounters', label: 'Shared Encounters' },
    { path: '/arcade', label: 'Arcade' },
    { path: '/documentation', label: 'Help' },
];

export const ADMIN_NAVIGATION_LINK: NavigationItem = { path: '/admin', label: 'Admin Panel' };
