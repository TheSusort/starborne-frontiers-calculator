import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { PageLayout } from '../components/ui';
import Seo from '../components/seo/Seo';
import { SEO_CONFIG } from '../constants/seo';
import { CHANGELOG } from '../constants/changelog';
import { CURRENT_VERSION } from '../constants/version';
import { ABILITIES } from '../utils/arcade/assault/abilities';

const DocumentationPage: React.FC = () => {
    const location = useLocation();

    useEffect(() => {
        // If there's a hash in the URL, scroll to that section
        if (location.hash) {
            const element = document.getElementById(location.hash.slice(1));
            if (element) {
                // Add a small delay to ensure the page has rendered
                setTimeout(() => {
                    element.scrollIntoView({ behavior: 'smooth' });
                }, 100);
            }
        }
    }, [location]);

    return (
        <>
            <Seo {...SEO_CONFIG.documentation} />
            <PageLayout
                title="Documentation"
                description="Comprehensive guide to using the Starborne Planner tool for ship management, gear optimization, and battle simulations."
            >
                <div className="space-y-8 [counter-reset:section] [counter-reset:index]">
                    {/* Table of Contents */}
                    <nav className="card">
                        <h2 className="text-xl font-semibold mb-4">Table of Contents</h2>
                        <hr className="mb-4" />
                        <h4 className="text-lg font-semibold mb-4">Help</h4>
                        <ul className="space-y-2 [counter-reset:index]">
                            <li className="[counter-increment:index]">
                                <a
                                    href="#getting-started"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Getting Started
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#tips-tricks"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Tips & Tricks
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a href="#FAQ" className="text-primary hover:text-primary-light">
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        FAQ
                                    </span>
                                </a>
                            </li>
                        </ul>
                        <hr className="my-4" />
                        <h4 className="text-lg font-semibold mb-4">Documentation</h4>
                        <ul className="space-y-2">
                            <li className="[counter-increment:index]">
                                <a
                                    href="#ship-management"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Ship Management
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#inventory-management"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Inventory Management
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#autogear"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Autogear
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#community-recommendations"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Community Recommendations
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#engineering-stats"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Engineering Stats
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#loadouts"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Loadouts
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#ship-database"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Ship Database
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#effect-index"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Effect Index
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#squad-leaders"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Squad Leaders
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#leaderboards"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Leaderboards
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a href="#lore" className="text-primary hover:text-primary-light">
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Lore
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#calculators"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Calculators
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#encounters"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Encounter Notes
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#shared-encounters"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Shared Encounters
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#statistics"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Statistics
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#simulation"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Simulation
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#combat-simulator"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Combat Simulator
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a href="#themes" className="text-primary hover:text-primary-light">
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Themes & Appearance
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#profile"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Profile & Account
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#ai-assistants"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        AI Assistants (MCP)
                                    </span>
                                </a>
                            </li>
                            <li className="[counter-increment:index]">
                                <a
                                    href="#changelog"
                                    className="text-primary hover:text-primary-light"
                                >
                                    <span className="before:content-[counter(index)'.'] before:mr-2">
                                        Changelog
                                    </span>
                                </a>
                            </li>
                        </ul>
                    </nav>

                    <h2 className="text-2xl font-bold before:mr-2">Help</h2>
                    <hr className="mb-4" />

                    {/* Getting Started Section */}
                    <section id="getting-started" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Getting Started
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Introduction</h3>
                            <p className="mb-4">
                                Welcome to the Starborne Frontiers Calculator, your comprehensive
                                tool for optimizing your fleet and gear in Starborne Frontiers. This
                                guide will help you understand and make the most of all the features
                                available.
                            </p>

                            <p className="text-theme-text-secondary">
                                New to Starborne Frontiers itself rather than this planner? Start
                                with{' '}
                                <Link
                                    to="/basics"
                                    className="text-primary hover:text-primary-light"
                                >
                                    Game Basics
                                </Link>{' '}
                                — what the stats do, what the roles are for, and how targeting picks
                                who gets hit.
                            </p>

                            <div>
                                <h3 className="text-xl font-semibold mb-2">Finding Your Way</h3>
                                <p className="text-theme-text">
                                    Press <kbd className="font-numeric">Ctrl+K</kbd> (
                                    <kbd className="font-numeric">⌘K</kbd> on a Mac) or choose
                                    &quot;Go to&quot; in the menu to jump to any page or to one of
                                    your ships. Type part of a name, move with the arrow keys and
                                    press Enter. Type &quot;autogear&quot; and a ship name to open
                                    that ship in Autogear.
                                </p>
                            </div>

                            <div>
                                <h3 className="text-xl font-semibold mb-2">
                                    Importing Your Game Data
                                </h3>
                                <div className="space-y-4">
                                    <p className="text-theme-text">
                                        To get started, you&apos;ll need to import your game data.
                                        This process requires the Windows version of Starborne
                                        Frontiers, which can be accessed through either:
                                    </p>
                                    <ul className="list-disc pl-6 space-y-2 text-theme-text">
                                        <li>The standalone Windows client</li>
                                        <li>The Steam client</li>
                                    </ul>

                                    <div className="card">
                                        <h4 className="font-semibold text-primary mb-2">
                                            Steps to Export Data:
                                        </h4>
                                        <ol className="list-decimal pl-6 space-y-2 text-theme-text">
                                            <li>Open Starborne Frontiers in Windows</li>
                                            <li>
                                                Click on{' '}
                                                <span className="text-primary">Settings</span>
                                            </li>
                                            <li>
                                                Navigate to{' '}
                                                <span className="text-primary">Account</span>
                                            </li>
                                            <li>
                                                Click{' '}
                                                <span className="text-primary">
                                                    Export Player Data
                                                </span>
                                            </li>
                                            <li>
                                                This will download a JSON file containing your game
                                                data
                                            </li>
                                        </ol>

                                        <div className="mt-4">
                                            <h4 className="font-semibold text-primary mb-2">
                                                Video Guide:
                                            </h4>
                                            <div className="relative w-full max-w-2xl border border-dark-border">
                                                <video
                                                    className="w-full h-auto"
                                                    autoPlay
                                                    loop
                                                    muted
                                                    playsInline
                                                >
                                                    <source
                                                        src="/videos/export.mp4"
                                                        type="video/mp4"
                                                    />
                                                    Your browser does not support the video tag.
                                                </video>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="card">
                                        <h4 className="font-semibold text-primary mb-2">
                                            Importing into the Calculator:
                                        </h4>
                                        <ol className="list-decimal pl-6 space-y-2 text-theme-text">
                                            <li>
                                                Locate the yellow{' '}
                                                <span className="text-primary">Import Data</span>{' '}
                                                button in the sidebar
                                            </li>
                                            <li>
                                                Click the button and select your exported JSON file
                                            </li>
                                            <li>
                                                An <strong>Import Complete</strong> summary appears
                                                showing what changed: new/leveled/refitted ships by
                                                rarity, gear count delta, and any new legendary
                                                6-star gear highlights
                                            </li>
                                            <li>
                                                The app updates in-place — no page reload required
                                            </li>
                                        </ol>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Tips & Tricks Section */}
                    <section id="tips-tricks" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Tips & Tricks
                        </h2>
                        <div className="card">
                            <h3 className="text-xl font-semibold mb-2">Best Practices</h3>
                            <ul className="list-disc pl-6 space-y-2">
                                <li>
                                    Edit ships to give them the proper role, to make autogearing
                                    faster. This persists between imports.
                                </li>
                                <li>
                                    Use the equipment lock feature often to lock the equipment on
                                    the ships you don&apos;t want to be touched. This persists
                                    between imports.
                                </li>
                                <li>
                                    Always run autogear multiple times to find the best combination.
                                </li>
                                <li>
                                    Regularly import new data from the game, to get the latest gear.
                                </li>
                                <li>
                                    Regularly run the optimizer for your MVPs, to make sure you are
                                    getting the best possible gear.
                                </li>
                                <li>
                                    Check out Gear -&gt; Upgrade Analysis, to locate gear pieces
                                    most likely to improve role scores the most.
                                </li>
                            </ul>

                            <h3 className="text-xl font-semibold mt-6 mb-2">Example workflow</h3>
                            <p>
                                Here is an example workflow of how to use the calculator to autogear
                                your fleet.
                            </p>
                            <ul className="list-disc pl-6 space-y-2">
                                <li>Import your game data</li>
                                <li>
                                    If first time using the calculator, edit ships to give them the
                                    proper role.
                                </li>
                                <li>Optimize the most important units first, arena/vault teams</li>
                                <li>
                                    Toggle the lock on the autogear page, when you find a good gear
                                    combination, equip stuff in the game, before continuing to the
                                    next ship.
                                </li>
                                <li>
                                    Then depending on the content you want to do, repeat the process
                                    on the situational ships, for example Faction Ops. Unlock the
                                    arena/vault teams if you need the best possible gear here.
                                </li>
                                <li>
                                    After the content runs are done, unlock the situational ships,
                                    and optimize the MVPs again, if these were touched.
                                </li>
                            </ul>
                        </div>
                    </section>

                    {/* FAQ Section */}
                    <section id="FAQ" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            FAQ
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">FAQ</h3>
                            <p className="text-theme-text">
                                Here are some frequently asked questions about the app.
                            </p>
                            <ul className="list-disc pl-6 space-y-4">
                                <li className="flex flex-col gap-1">
                                    <span className="text-primary">
                                        What is the purpose of the app?
                                    </span>
                                    The purpose of the app is to help you with gear management and
                                    quickly optimize your ships. Do you spend a lot of time gear
                                    swapping when doing faction ops, or just a wild amount of
                                    credits on gearing up all your ships? The autogear feature is a
                                    tool to help you quickly find the best gear for your ships for
                                    any content, and easily keep track of what gear is going where.
                                </li>
                                <li className="flex flex-col gap-1">
                                    <span className="text-primary">
                                        Why would I use this, when I have a spreadsheet with all my
                                        ships and gear?
                                    </span>
                                    This community has an untamable passion for spreadsheets, but
                                    this is more efficient, I promise you. It has integrated import
                                    with game data, so you can easily import your gear and fleet,
                                    and find better gear combinations depending on a lot of
                                    different roles and requirements. It will also tell you what
                                    ships you need to move gear from if its already equipped.
                                    Engineering and implants are also factored in.
                                </li>
                                <li className="flex flex-col gap-1">
                                    <span className="text-primary">
                                        Do I need a huge game account to use this?
                                    </span>
                                    No, it will work with any size of game account, wether newly
                                    started or old time whale, or anything in between.
                                </li>
                                <li className="flex flex-col gap-1">
                                    <span className="text-primary">
                                        How do I import my game data?
                                    </span>
                                    <span>
                                        You can import your game data by clicking the import button
                                        in the sidebar. Check out the{' '}
                                        <Link to="/documentation#getting-started">
                                            Getting Started
                                        </Link>{' '}
                                        section for more information.
                                    </span>
                                </li>
                                <li className="flex flex-col gap-1">
                                    <span className="text-primary">
                                        Does the app work without an account?
                                    </span>
                                    Yes, the app works without an account. You can import your game
                                    data and use the app, but what you do will not be synced across
                                    devices.
                                </li>
                                <li className="flex flex-col gap-1">
                                    <span className="text-primary">
                                        How do I delete my account?
                                    </span>
                                    You can delete your account by clicking the delete account
                                    button in the Profile page, inside the Backup & Restore section.
                                </li>
                            </ul>
                        </div>
                    </section>

                    <hr className="my-4" />
                    <h2 className="text-2xl font-bold before:mr-2">Documentation</h2>
                    <hr className="mb-4" />

                    {/* Ship Management Section */}
                    <section id="ship-management" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Ship Management
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Ship Cards</h3>
                            <p className="text-theme-text">
                                Each ship in your fleet is displayed as a card containing
                                comprehensive information and management options.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Ship Information
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <span className="text-primary">Basic Info:</span> Name
                                    </li>
                                    <li>
                                        <span className="text-primary">Faction:</span> The
                                        ship&apos;s faction icon
                                    </li>
                                    <li>
                                        <span className="text-primary">Role:</span> Ship role (e.g.,
                                        Attacker, Defender) is displayed by the role icon.
                                    </li>
                                    <li>
                                        <span className="text-primary">Affinity:</span> The
                                        ship&apos;s elemental affinity is displayed by the color of
                                        the role icon.
                                    </li>
                                    <li>
                                        <span className="text-primary">Rank:</span> Current ship
                                        rank displayed as white stars.
                                    </li>
                                    <li>
                                        <span className="text-primary">Refit Level:</span> Number of
                                        gold stars (★) indicating refit progress
                                    </li>
                                    <li>
                                        <span className="text-primary">Equipment:</span> Currently
                                        equipped gear pieces
                                    </li>
                                    <li>
                                        <span className="text-primary">Active Sets:</span> Currently
                                        active gear set bonuses
                                    </li>
                                    <li>
                                        <span className="text-primary">Implants:</span> Installed
                                        implants, their effects, and their description.
                                    </li>
                                    <li>
                                        <span className="text-primary">Final Stats:</span> Total
                                        stats including all bonuses.
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Ship Actions</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <span className="text-primary">Equip Gear:</span> Manually
                                        equip gear pieces to different slots
                                    </li>
                                    <li>
                                        <span className="text-primary">Unequip All:</span> Remove
                                        all currently equipped gear
                                    </li>
                                    <li>
                                        <span className="text-primary">Lock Equipment:</span>{' '}
                                        Prevent gear from being changed by autogear
                                    </li>
                                    <li>
                                        <span className="text-primary">Calibrate Gear:</span> Quick
                                        access to calibrate gear for this ship
                                    </li>
                                    <li>
                                        <span className="text-primary">Ship Details:</span> View
                                        detailed ship information in the ship database
                                    </li>
                                    <li>
                                        <span className="text-primary">Quick Autogear:</span> Direct
                                        access to autogear for this specific ship
                                    </li>
                                    <li>
                                        <span className="text-primary">Simulator:</span> Quick
                                        access to battle simulation with this ship
                                    </li>
                                    <li>
                                        <span className="text-primary">Compare Ships:</span> Add
                                        ships to comparison panel to view stats side-by-side
                                    </li>
                                    <li>
                                        <span className="text-primary">Delete Ship:</span> Remove
                                        the ship from your fleet
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Ship Comparison</h4>
                                <p className="text-theme-text mb-2">
                                    Compare multiple ships side-by-side to analyze their stats and
                                    gear configurations:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Click &quot;Compare&quot; on ship cards to add them to the
                                        comparison panel
                                    </li>
                                    <li>View up to 4 ships at once</li>
                                    <li>Compare final stats, gear, and set bonuses</li>
                                    <li>
                                        Also available in Ship Database for comparing base stats
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Starred Ship Alerts
                                </h4>
                                <p className="text-theme-text mb-2">
                                    When starred ships have empty gear slots, a floating panel
                                    appears in the bottom-right corner:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Click a ship name to go directly to Autogear with that ship
                                        pre-selected
                                    </li>
                                    <li>
                                        When there are 2 or more ships, an{' '}
                                        <span className="text-primary">Autogear All</span> button
                                        appears — it loads all of them into the Autogear queue at
                                        once
                                    </li>
                                    <li>
                                        The panel can be minimized to a small badge and restored by
                                        clicking the badge
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Filtering and Sorting
                                </h4>
                                <p className="text-theme-text mb-2">
                                    The ship management interface includes powerful filtering and
                                    sorting capabilities:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <span className="text-primary">Faction Filter:</span> Filter
                                        ships by their faction
                                    </li>
                                    <li>
                                        <span className="text-primary">Ship Type Filter:</span>{' '}
                                        Filter by ship type (e.g., Cruiser, Battleship)
                                    </li>
                                    <li>
                                        <span className="text-primary">Rarity Filter:</span> Filter
                                        by ship rarity
                                    </li>
                                    <li>
                                        <span className="text-primary">Affinity Filter:</span>{' '}
                                        Filter by elemental affinity
                                    </li>
                                    <li>
                                        <span className="text-primary">Empty Slot Filters:</span>{' '}
                                        Under Ship Status, show ships with an empty gear or implant
                                        slot
                                    </li>
                                    <li>
                                        <span className="text-primary">Equipment Lock Filter:</span>{' '}
                                        Show only ships with locked equipment
                                    </li>
                                    <li>
                                        <span className="text-primary">
                                            Skill Targeting Filters:
                                        </span>{' '}
                                        Filter by &quot;Target&quot; (target selection: Front, Back,
                                        Skip, All, Self, Allies, Other Allies) and{' '}
                                        &quot;Pattern&quot; (AoE pattern shape)
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Sorting Options</h4>
                                <p className="text-theme-text mb-2">
                                    Ships can be sorted by various criteria:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Date Added (default)</li>
                                    <li>Name (alphabetical)</li>
                                    <li>Ship Type</li>
                                    <li>Faction</li>
                                    <li>Rarity</li>
                                    <li>Number of Equipped Gear</li>
                                    <li>Any individual stat (e.g., Attack, Defense, Speed)</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Search Functionality
                                </h4>
                                <p className="text-theme-text mb-2">
                                    The search feature allows you to find ships by:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1 mt-2">
                                    <li>Ship name</li>
                                    <li>Ship type</li>
                                    <li>Faction name</li>
                                    <li>Affinity</li>
                                    <li>
                                        Targeting terms (e.g. &quot;cone&quot; or
                                        &quot;backline&quot;)
                                    </li>
                                </ul>
                                <p className="text-theme-text mt-2">
                                    The search is case-insensitive and updates results in real-time
                                    as you type.
                                </p>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tips</h4>
                                <ul className="text-yellow-100 space-y-2">
                                    <li>
                                        Use the equipment lock feature to prevent autogear from
                                        changing specific ship setups
                                    </li>
                                    <li>
                                        Combine filters to quickly find specific ship combinations
                                    </li>
                                    <li>
                                        Sort by stats to identify your strongest ships in specific
                                        areas
                                    </li>
                                    <li>
                                        Use the search function to quickly locate ships when you
                                        have a large fleet
                                    </li>
                                </ul>
                            </div>

                            <h3 className="text-xl font-semibold mt-6 mb-2">Ship Details Page</h3>
                            <p className="text-theme-text">
                                The ship details page shows detailed information about a specific
                                ship. Including:
                            </p>
                            <ul className="list-disc pl-6 space-y-2">
                                <li>Complete stats breakdown</li>
                                <li>Equipment</li>
                                <li>Implants</li>
                                <li>Score breakdown by gear slots</li>
                                <li>Upgrade analysis based on gear slots</li>
                                <li>Ship skills</li>
                            </ul>

                            <div className="p-4 bg-dark-lighter mt-4">
                                <h4 className="font-semibold text-primary mb-2">Skills Card</h4>
                                <p className="text-theme-text mb-2">
                                    The Skills card shows each of your ship&apos;s skills — Active,
                                    Charge (with turn count), and Passive R1/R2/R4 — with full
                                    formatted skill text. Damage values are highlighted in orange,
                                    buff and debuff names are underlined with tooltip descriptions,
                                    and beneficial effects appear in green. Hovering an Active or
                                    Charge skill shows a board diagram of its targeting footprint —
                                    which cells the skill hits (red = primary target, orange =
                                    splash).
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Inventory Management Section */}
                    <section
                        id="inventory-management"
                        className="space-y-4 [counter-increment:section]"
                    >
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Inventory Management
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Gear Cards</h3>
                            <p className="text-theme-text">
                                Each piece of gear in your inventory is displayed as a card
                                containing detailed information and management options.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Gear Information
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <span className="text-primary">Header:</span>
                                        <ul className="list-disc pl-4 mt-1">
                                            <li>Slot type with icon (e.g., Weapon, Armor)</li>
                                            <li>Stars (★) and Level indicator</li>
                                            <li>
                                                For implants: Implant slot type (Major/Ultimate)
                                            </li>
                                        </ul>
                                    </li>
                                    <li>
                                        <span className="text-primary">Main Stat:</span> Primary
                                        stat with value and type
                                    </li>
                                    <li>
                                        <span className="text-primary">Sub Stats:</span> List of
                                        secondary stats with values
                                    </li>
                                    <li>
                                        <span className="text-primary">Set Bonus:</span>
                                        <ul className="list-disc pl-4 mt-1">
                                            <li>Set name</li>
                                            <li>Set bonus stats</li>
                                            <li>Set bonus description</li>
                                        </ul>
                                    </li>
                                    <li>
                                        <span className="text-primary">Implant Details:</span> (for
                                        implants only)
                                        <ul className="list-disc pl-4 mt-1">
                                            <li>Implant name and icon</li>
                                            <li>Description (for Major and Ultimate implants)</li>
                                        </ul>
                                    </li>
                                    <li>
                                        <span className="text-primary">Equipped Status:</span> Shows
                                        which ship is using this gear
                                    </li>
                                </ul>
                                <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                    <h4 className="font-semibold text-blue-200 mb-2">
                                        Visual Indicators
                                    </h4>
                                    <ul className="text-blue-100 list-disc pl-4 space-y-1">
                                        <li>Rarity is indicated by border color and text color</li>
                                        <li>Set icon is displayed next to the slot type</li>
                                        <li>Implant icon is shown for implant slots</li>
                                        <li>Stars are shown in yellow (★)</li>
                                    </ul>
                                </div>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Gear Actions</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <span className="text-primary">Edit:</span> Modify gear
                                        details (not available for implants). Edit mode uses a
                                        compact layout — slot, stars, rarity, set, and main stat
                                        type are locked and shown as a read-only summary. Only level
                                        and substats are editable:
                                        <ul className="list-disc pl-4 mt-1">
                                            <li>
                                                <span className="text-primary">Level:</span>{' '}
                                                Adjusting the level automatically recalculates the
                                                main stat value from the game&apos;s lookup table.
                                            </li>
                                            <li>
                                                <span className="text-primary">Substats:</span> The
                                                number of substat slots available depends on rarity
                                                and level. Rare gear unlocks a third slot at level
                                                12 and a fourth at level 16. Epic gear unlocks a
                                                fourth slot at level 16. Legendary gear starts with
                                                all four slots available.
                                            </li>
                                        </ul>
                                    </li>
                                    <li>
                                        <span className="text-primary">Remove:</span> Delete the
                                        gear piece
                                    </li>
                                    <li>
                                        <span className="text-primary">Equip:</span> (in select
                                        mode) Equip to a ship
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Filtering and Sorting
                                </h4>
                                <p className="text-theme-text mb-2">
                                    The gear management interface includes powerful filtering and
                                    sorting capabilities:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <span className="text-primary">Slot Filter:</span> Filter by
                                        gear slot type
                                    </li>
                                    <li>
                                        <span className="text-primary">Rarity Filter:</span> Filter
                                        by gear rarity
                                    </li>
                                    <li>
                                        <span className="text-primary">Set Filter:</span> Filter by
                                        gear set
                                    </li>
                                    <li>
                                        <span className="text-primary">Equipped Filter:</span> Show
                                        equipped or unequipped gear
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Search Functionality
                                </h4>
                                <p className="text-theme-text mb-2">
                                    The search feature allows you to find gear by:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Gear name</li>
                                    <li>Slot type</li>
                                    <li>Set name</li>
                                    <li>Rarity</li>
                                    <li>Stat names and values</li>
                                    <li>Equipped ship name</li>
                                </ul>
                                <p className="text-theme-text mt-2">
                                    The search is case-insensitive and updates results in real-time
                                    as you type.
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Sorting Options</h4>
                                <p className="text-theme-text mb-2">
                                    Gear can be sorted by various criteria:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Date Added (default)</li>
                                    <li>Level</li>
                                    <li>Stars</li>
                                    <li>Rarity</li>
                                </ul>
                            </div>

                            <h3 className="text-xl font-semibold mb-2">Gear Page Tabs</h3>
                            <p className="text-theme-text mb-4">
                                The Gear page has five tabs for different management features:
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Inventory Tab</h4>
                                <p className="text-theme-text">
                                    Your main gear inventory with filtering, sorting, and search
                                    capabilities as described above.
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Calibration Tab</h4>
                                <p className="text-theme-text mb-2">
                                    Gear calibration is an in-game feature that boosts your
                                    gear&apos;s main stat when calibrated to a specific ship.
                                    Requirements: level 16 gear with 5 or 6 stars.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Calibration Candidates:</strong> Find your best gear
                                        pieces to calibrate for each role, ranked by potential score
                                        improvement
                                    </li>
                                    <li>
                                        <strong>Ship Analysis:</strong> Select a specific ship to
                                        see which of their equipped gear would benefit most from
                                        calibration
                                    </li>
                                    <li>
                                        Calibration bonuses vary by stat type (flat attack doubles,
                                        HP gains ~50%, percentage stats gain 5-7 points)
                                    </li>
                                    <li>
                                        Quick access via &quot;Calibrate Gear&quot; in ship dropdown
                                        menus
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Upgrade Analysis Tab
                                </h4>
                                <p className="text-theme-text mb-2">
                                    This tab shows which gear pieces are most likely to improve your
                                    role scores when upgraded. It simulates upgrading unlevelled
                                    gear 10 times, scores each result using the role scoring system,
                                    and averages the results.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        A coverage grid at the top shows, once per gear slot, how
                                        many level 16 pieces you own, and for each role and slot how
                                        much farming it would pay off. It reads your inventory
                                        directly, so it is there before you run an analysis
                                    </li>
                                    <li>
                                        <strong>Priority</strong> compares your best pieces for that
                                        role and slot against the same number of typical good pieces
                                        for it, not the single best possible roll. A high percentage
                                        means farming that role and slot would help; a low
                                        percentage means you are already close to the best you can
                                        get
                                    </li>
                                    <li>
                                        The grid header&apos;s{' '}
                                        <strong>Target pieces per slot</strong> control sets how
                                        many pieces that comparison samples (default 20); raising it
                                        asks a harder question of a deep inventory, so priority
                                        reads higher across the board
                                    </li>
                                    <li>
                                        Role cards and each card&apos;s slot tabs are ordered by
                                        that same priority, so whatever is most worth farming comes
                                        first. Clicking a grid cell selects that slot&apos;s tab,
                                        and scrolls to the role card once you have run an analysis
                                    </li>
                                    <li>
                                        A piece carrying a set bonus is credited its share of that
                                        set: the set&apos;s stats divided by the pieces needed to
                                        activate it
                                    </li>
                                    <li>
                                        Results are displayed per role, sorted by score improvement
                                    </li>
                                    <li>Helps identify high-potential gear worth investing in</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Simulate Upgrades Tab
                                </h4>
                                <p className="text-theme-text mb-2">
                                    Simulate upgrading all your unlevelled gear to see potential
                                    outcomes:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Click &quot;Simulate Upgrades&quot; to randomly upgrade all
                                        unlevelled gear (like the in-game RNG)
                                    </li>
                                    <li>Upgraded stats are displayed on gear cards</li>
                                    <li>
                                        Use &quot;Clear Upgrades&quot; to reset to original stats
                                    </li>
                                    <li>
                                        Enable &quot;Use upgraded stats&quot; in autogear to factor
                                        simulated upgrades into optimization
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Wishlist Tab</h4>
                                <p className="text-theme-text mb-2">
                                    The Wishlist tab lets you track gear you are actively farming.
                                    Each entry describes the kind of gear you are looking for, so
                                    you can quickly check whether any newly imported drops match
                                    your goals.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Adding an entry:</strong> Optionally give it a name
                                        (up to 64 characters); left blank, it is named from the
                                        filters, for example &quot;6★ Legendary Weapon · ATK% +
                                        CR&quot;. Set any combination of filters: stars, rarity,
                                        slot, gear set (with a text filter to find sets quickly),
                                        main stat, and substats. Main stat options narrow to what
                                        the selected slots can roll. All active filters use AND
                                        logic: a gear piece must satisfy every filter to match.
                                        Leaving a filter unset means it matches anything.
                                    </li>
                                    <li>
                                        <strong>Editing, copying and deleting:</strong> Each entry
                                        row has edit, copy and delete buttons. Copy opens the form
                                        prefilled with the entry; delete asks for confirmation. If
                                        saving or deleting fails, you get an error message and
                                        nothing is lost.
                                    </li>
                                    <li>
                                        <strong>Entry results:</strong> Each entry row shows how
                                        many gear pieces in your inventory match it. Click a row to
                                        see its matching gear below. Use &quot;Hide max
                                        levelled&quot;, &quot;Hide all levelled&quot; and &quot;Hide
                                        equipped&quot; to narrow the list; each card shows which
                                        ship the piece is equipped on. Use the up and down arrows on
                                        a row to change the order of your entries.
                                    </li>
                                    <li>
                                        <strong>Groups:</strong> Type a name in an entry&apos;s
                                        &quot;Group&quot; field (existing groups are suggested) to
                                        list it under that group. Each group header shows how many
                                        entries and matches it holds and its best upgrade for a
                                        ship. Click a header to collapse the group; this is
                                        remembered in your browser. The arrows on a header move the
                                        whole group, and an entry&apos;s arrows move it within its
                                        group. Entries without a group are listed last under
                                        &quot;Ungrouped&quot;.
                                    </li>
                                    <li>
                                        <strong>From ship:</strong> Click &quot;From ship&quot; and
                                        pick a ship to get two entries built from its saved autogear
                                        settings: one for weapon, hull and generator, and one for
                                        sensor, software and thrusters with the main stats it wants.
                                        Both look for the stats and gear sets its scoring uses, and
                                        you choose how many of those substats a piece needs. A ship
                                        without saved settings uses its role&apos;s defaults. The
                                        entries go into a group named after the ship and target it.
                                        Doing this again for the same ship replaces the entries made
                                        this way; entries you added to the group yourself are kept.
                                    </li>
                                    <li>
                                        <strong>Targets:</strong> An entry can target a role or a
                                        specific ship. Matches are then scored the way Upgrade
                                        Analysis scores gear (role formula, 40 simulated upgrades
                                        per piece). For a ship, each match is compared with the
                                        piece it wears in that slot, set bonuses included, now and
                                        once both are levelled to 16; an empty slot makes every
                                        match an upgrade. For a role, each match is ranked against
                                        every piece you own in that slot, and the top 3 count as
                                        upgrades. Results are sorted best first with a badge on each
                                        card, and non-upgrades are dimmed. If the ship is gone from
                                        your fleet, matches are listed without scores. Simulated
                                        upgrades are random, so ranks can shift by one or two
                                        between views.
                                    </li>
                                    <li>
                                        <strong>Linking with Upgrade Analysis:</strong> Choose
                                        &quot;Save as wishlist entry&quot; in the Upgrade Config
                                        panel to turn the selected ship or role, stats, gear sets
                                        and rarity into an entry (hidden when no ship or role is
                                        set). Targeted entries have an &quot;Open in Upgrade
                                        Analysis&quot; button that applies the same settings.
                                    </li>
                                    <li>
                                        <strong>Import Summary integration:</strong> After importing
                                        game data, newly imported gear that matches any wishlist
                                        entry appears in a &quot;Wishlist Hits&quot; section inside
                                        the Import Summary modal, next to Notable Gear. A piece
                                        matching several entries is listed once with every entry
                                        name. Hits for targeted entries carry the same badges and
                                        are listed upgrades first, with non-upgrades dimmed. This
                                        section is hidden on a first-ever import, when there is no
                                        previous import to compare against.
                                    </li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Sell Filters Tab
                                </h4>
                                <p className="text-theme-text mb-2">
                                    The Sell filters tab tells you which filters to set in the game
                                    to sell off useless gear. Each filter lists the slots, ranks,
                                    rarities, sets, primary stats and sub stats to pick, and how
                                    many pieces and credits it is worth. Before you sell, import
                                    your latest game data and set both Equipped and Levelled to Hide
                                    in the game.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Best pieces to keep:</strong> A piece is useless
                                        when it is not among this many best for its slot in any
                                        role, scored as if upgraded to level 16. Each role counts
                                        twice: once by its own stats, and once by the best mix of
                                        those stats and speed. Gear you already use counts among the
                                        best. The best pieces of each set for each slot and role are
                                        always kept, and so is gear that is calibrated or part of a
                                        loadout.
                                    </li>
                                    <li>
                                        <strong>Allow up to 2% good pieces:</strong> Sells more, but
                                        up to 2% of what a filter sells can be gear worth keeping.
                                        Those pieces are listed so you can lock them first.
                                    </li>
                                    <li>
                                        <strong>Done:</strong> Tick off filters as you go. Locked
                                        gear is not part of the import, so the game may sell a
                                        little less than shown.
                                    </li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tips</h4>
                                <ul className="text-yellow-100 space-y-2">
                                    <li>
                                        Use the equipped filter to quickly find gear that&apos;s not
                                        being used
                                    </li>
                                    <li>
                                        Search by stat names to find gear with specific stat
                                        combinations
                                    </li>
                                    <li>
                                        Check the Upgrade Analysis tab regularly to identify gear
                                        that has a good probability of being a good piece, once
                                        upgraded.
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Gear Optimization Section */}
                    <section id="autogear" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Autogear
                        </h2>
                        <div className="card">
                            <h3 className="text-xl font-semibold mb-2">Autogear System</h3>
                            <p className="mb-4">
                                The autogear system uses advanced algorithms to find the optimal
                                gear combinations for your ships. It takes into account various
                                factors including:
                            </p>
                            <ul className="list-disc pl-6 space-y-2">
                                <li>Ship role and type</li>
                                <li>Stat priorities and requirements</li>
                                <li>Gear set bonuses</li>
                                <li>Equipment constraints</li>
                                <li>Stat bonuses and synergies</li>
                            </ul>

                            <div className="space-y-4">
                                <h3 className="text-xl font-semibold mt-6 mb-2">
                                    Ship Roles and Scoring
                                </h3>
                                <div className="space-y-4">
                                    <p className="text-theme-text">
                                        Each ship role has specific scoring criteria that determine
                                        how gear combinations are evaluated. Understanding these
                                        criteria helps you make better decisions about gear
                                        optimization.
                                        <br />
                                        <br />
                                        <strong>
                                            PRO TIP: Edit ship roles in the ships page to
                                            automatically set the chosen role for the autogear tool.
                                            Roles persists through imports.
                                        </strong>
                                    </p>
                                    <h4 className="text-lg font-semibold">Attacker Roles</h4>
                                    <div className="flex flex-wrap gap-4">
                                        <div className="card">
                                            <h4 className="font-semibold text-primary">Attacker</h4>
                                            <p className="text-theme-text">
                                                Focuses on maximizing damage output through:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Base attack damage</li>
                                                <li>Critical hit chance and damage</li>
                                                <li>Defense penetration</li>
                                            </ul>
                                        </div>
                                    </div>
                                    <h4 className="text-lg font-semibold">Defender Roles</h4>
                                    <div className="flex flex-wrap gap-4">
                                        <div className="card">
                                            <h4 className="font-semibold text-primary">Defender</h4>
                                            <p className="text-theme-text">
                                                Optimizes for survival through:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>
                                                    Effective HP (HP, defence, and crit damage
                                                    reduction, assuming enemies always crit)
                                                </li>
                                                <li>Healing and shield regeneration</li>
                                                <li>Survival rounds calculation</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Defender (Security)
                                            </h4>
                                            <p className="text-theme-text">
                                                Combines defensive capabilities with security:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Base defender score</li>
                                                <li>Security stat multiplier</li>
                                                <li>Balanced defensive stats</li>
                                            </ul>
                                        </div>
                                    </div>
                                    <h4 className="text-lg font-semibold">Debuffer Roles</h4>
                                    <div className="flex flex-wrap gap-4">
                                        <div className="card">
                                            <h4 className="font-semibold text-primary">Debuffer</h4>
                                            <p className="text-theme-text">
                                                Specializes in hacking and damage:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Hacking stat × DPS</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Debuffer (Defensive)
                                            </h4>
                                            <p className="text-theme-text">
                                                Balances hacking with survivability:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Hacking stat × Effective HP</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Debuffer (Defensive, Security)
                                            </h4>
                                            <p className="text-theme-text">
                                                Anti-debuffer specialist with survivability:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Hacking × Security × Effective HP</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Debuffer (Bomber)
                                            </h4>
                                            <p className="text-theme-text">
                                                Focuses on hacking and raw attack power:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Hacking stat × Attack</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Debuffer (Corrosion)
                                            </h4>
                                            <p className="text-theme-text">
                                                DoT specialist for long-term damage:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Hacking stat × Decimation</li>
                                                <li>
                                                    A complete Viral set scores 1.5× when the active
                                                    or charged skill applies a DoT, since those DoTs
                                                    last a turn longer
                                                </li>
                                                <li>Optimized for corrosion stacking</li>
                                            </ul>
                                        </div>
                                    </div>
                                    <h4 className="text-lg font-semibold">Supporter Roles</h4>
                                    <div className="flex flex-wrap gap-4">
                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Supporter
                                            </h4>
                                            <p className="text-theme-text">
                                                Optimizes healing capabilities:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Base healing (15% of HP)</li>
                                                <li>Critical hit multiplier</li>
                                                <li>Heal modifier</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Supporter (Buffer)
                                            </h4>
                                            <p className="text-theme-text">
                                                Focuses on speed and defensive support:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Speed × 10 (base weight)</li>
                                                <li>
                                                    Boost set bonus (45,000 points for 4 or more
                                                    pieces)
                                                </li>
                                                <li>Effective HP (scaled down)</li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Supporter (Offensive)
                                            </h4>
                                            <p className="text-theme-text">
                                                Balances speed with attack power:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Speed × 10 (base weight)</li>
                                                <li>Attack power (square root scaled)</li>
                                                <li>
                                                    Boost set bonus (45,000 points for 4 or more
                                                    pieces)
                                                </li>
                                            </ul>
                                        </div>

                                        <div className="card">
                                            <h4 className="font-semibold text-primary">
                                                Supporter (Shield)
                                            </h4>
                                            <p className="text-theme-text">
                                                Maximizes shielding capability:
                                            </p>
                                            <ul className="text-theme-text list-disc pl-4 space-y-1">
                                                <li>Maximize HP</li>
                                                <li>
                                                    Best for ships that provide shields based on HP
                                                </li>
                                            </ul>
                                        </div>
                                    </div>
                                    <h4 className="text-lg font-semibold">Not a Role</h4>
                                    <div className="flex flex-wrap gap-4">
                                        <div className="card">
                                            <h4 className="font-semibold text-primary">Custom</h4>
                                            <p className="text-theme-text">
                                                Skip the built-in roles and build your own scoring
                                                formula from stats you pick, for ships that
                                                don&apos;t fit any role above.
                                            </p>
                                        </div>
                                    </div>
                                    <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                        <h4 className="font-semibold text-blue-200 mb-2">
                                            Scoring System Notes
                                        </h4>
                                        <ul className="text-blue-100 space-y-2">
                                            <li>
                                                Each role has a unique scoring formula that
                                                prioritizes different stats and combinations.
                                            </li>
                                            <li>
                                                Stat bonuses are applied after the base score
                                                calculation.
                                            </li>
                                            <li>
                                                Penalties are applied as percentage reductions to
                                                the final score.
                                            </li>
                                        </ul>
                                    </div>
                                </div>

                                <h3 className="text-xl font-semibold mt-6 mb-2">
                                    Configuration Options
                                </h3>

                                <p className="text-theme-text mb-4">
                                    Open Settings on a selected ship to pick a{' '}
                                    <strong>Strategy</strong> (role) and add{' '}
                                    <strong>Your tweaks</strong> on top — stat priorities, set
                                    requirements, or stat bonuses. Click{' '}
                                    <strong>+ Add tweak</strong> to choose a type, then fill in the
                                    form. Tweaks carry no reorder controls: every tweak is scored
                                    independently of the others, so list position makes no
                                    difference.
                                </p>

                                <div className="card">
                                    <h4 className="font-semibold">Stat Priorities</h4>
                                    <p className="text-theme-text">
                                        Define minimum and maximum values for specific stats. The
                                        algorithm will try to keep stats within these ranges while
                                        optimizing the overall build. You can also limit three
                                        derived stats: <strong>Effective HP</strong> — a
                                        survivability value combining HP, Defense, and crit damage
                                        reduction (assuming enemies always crit) —{' '}
                                        <strong>Direct Damage</strong> — an offensive value
                                        combining attack, crit rate, crit power, and defense
                                        penetration — and <strong>Crit Multiplier</strong> — how
                                        much crit rate and crit power multiply your damage by, on
                                        their own.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Each row has an <strong>Edit</strong> button (opens the form
                                        pre-filled) and supports inline number editing — click any
                                        number to change it directly.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Hard Requirements</h4>
                                    <p className="text-theme-text mb-2">
                                        Any min/max limit on a stat priority can be flagged as a{' '}
                                        <strong>Hard Requirement</strong> via the checkbox in the
                                        priority form. Soft limits work by penalizing the score when
                                        they&apos;re missed; the optimizer can still choose to miss
                                        them if the trade-off is worthwhile. Hard requirements are
                                        different &mdash; the optimizer is instructed to{' '}
                                        <em>never</em> pick a combo that violates them, if any
                                        feasible combo exists in your inventory.
                                    </p>
                                    <p className="text-theme-text">
                                        When none of its first three passes finds a combo that meets
                                        every hard requirement, the algorithm makes up to two more
                                        with fresh random starting points. If no pass produces a
                                        feasible combo, the result that misses the requirements by
                                        the least is shown, even if another combo scores higher,
                                        along with a list of which requirements were missed and by
                                        how much &mdash; so you can adjust your limits to something
                                        your inventory can actually hit.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Set Priorities</h4>
                                    <p className="text-theme-text">
                                        Specify which gear sets you want to complete and how many
                                        pieces of each set. The algorithm will prioritize completing
                                        these sets while maintaining stat requirements. Setting the
                                        count to 0, will prevent that gear set from being in the
                                        calculations.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Each row has an <strong>Edit</strong> button (opens the form
                                        pre-filled) and supports inline number editing — click any
                                        number to change it directly.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Stat Bonuses</h4>
                                    <p className="text-theme-text">
                                        Add bonus effects that contribute to the role score. For
                                        example, an attacker that gains extra damage equal to 10% of
                                        HP. <strong>Effective HP</strong>,{' '}
                                        <strong>Direct Damage</strong>, and{' '}
                                        <strong>Crit Multiplier</strong> can all be used as bonus
                                        stats too, not just as stat priorities. A Direct Damage or
                                        Crit Multiplier bonus is how you tell the optimizer that
                                        crit matters for a ship whose role formula does not read
                                        crit — some bombers, for instance.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Each row has an <strong>Edit</strong> button (opens the form
                                        pre-filled) and supports inline number editing — click any
                                        number to change it directly.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Stat bonuses need a <strong>role</strong> selected to have
                                        any effect — with no role (Custom strategy), the Scale
                                        picker entry is replaced by Formula stat, and any Scale rows
                                        left over from an earlier role are shown separately, marked
                                        unused.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Once you pick a stat, the form previews the score it adds to
                                        the selected ship before you save it — the same percentage
                                        can be decisive on one role and negligible on another, since
                                        role base scores differ by orders of magnitude.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Custom Formula</h4>
                                    <p className="text-theme-text">
                                        Pick <strong>Custom</strong> as the Strategy to build your
                                        own scoring formula instead of using a built-in role. Add a{' '}
                                        <strong>Formula stat</strong> tweak for each stat that
                                        matters, choosing a direction (as much, or as little, as
                                        possible) and how it counts: <strong>Multiplied</strong>{' '}
                                        stats have to be good on their own for the build to score
                                        well, so balanced builds win; <strong>Added</strong> stats
                                        top the score up without being able to carry it on their
                                        own. Two Multiplied stats mean both have to be good — one
                                        weak stat drags the whole score down.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Minimizing a stat is a preference, not a floor — it makes
                                        low values score better, but the optimizer can still pick a
                                        high value if it wins elsewhere. When you need a number
                                        held, add a Limits tweak with a min or max, and tick its
                                        Hard Requirement box: a limit on its own only penalizes a
                                        build that misses it, so the optimizer can still choose to
                                        miss it.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        A Multiplied stat also has an <strong>Importance</strong> —
                                        Slight, Normal, or Heavy — which raises its contribution to
                                        a power before the core stats are multiplied together. With
                                        only one Multiplied stat and no Added stats, Importance
                                        can&apos;t change anything: raising a single term to a power
                                        is a monotone transform, so every build keeps the same
                                        ranking regardless of which setting you pick. The formula
                                        list hides the Importance readout on a lone Multiplied stat
                                        for that reason.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        A Multiplied, maximized row can also score a weighted sum of
                                        other stats instead of its own raw value — add one or more
                                        stats and a weight under that row&apos;s own controls
                                        (something like Attack x2.100 for a skill that hits at
                                        210%), matching how the ship&apos;s kit actually scales
                                        rather than the plain stat.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        A Multiplied stat you&apos;re maximizing that your ship
                                        currently has none of scores that term at zero — and one
                                        zero term zeroes the whole product, however good the rest of
                                        the build is. Every candidate that cannot supply the stat
                                        ties at 0, leaving the optimizer nothing to choose between.
                                        Heal modifier is the common case: no gear slot rolls it, so
                                        only a set bonus such as Repair or Recovery can lift it off
                                        zero. If a stat can legitimately be zero, use an Added row
                                        for it instead; the formula list flags a maximized
                                        Multiplied row that is currently zero. A minimized row at
                                        zero is unaffected — zero is the best that row can be.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        While the formula is empty, a <strong>Start from</strong>{' '}
                                        picker lets you copy a built-in role&apos;s scoring in as
                                        editable rows — some roles translate exactly, others are
                                        noted as approximations. The formula card also shows the
                                        equipped build&apos;s current score; it is only meaningful
                                        relative to itself, so use it to confirm a change moved the
                                        score the way you expected, not as an absolute number.
                                        Autogear can&apos;t run until the formula has at least one
                                        stat — an empty formula would score every combination the
                                        same.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Off-Formula Notice</h4>
                                    <p className="text-theme-text">
                                        A role&apos;s formula only scores certain stats. When a
                                        ship&apos;s active or charged skill deals damage, repairs,
                                        or shields off a stat its role formula never looks at —
                                        Defence on a Debuffer, say — a notice appears under the role
                                        selector. It names the stat and says whether the formula
                                        ignores it outright or only credits it as part of a total
                                        the optimizer can trade away for something else. For a few
                                        ships nothing in their kit is driven by a gear stat at all;
                                        the notice says so plainly, and there is nothing to offer an
                                        equation or button for.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        For a role built around a single scalable quantity —
                                        Attacker, Debuffer and Debuffer(Bomber) score damage;
                                        Supporter scores repairs; Supporter(Shield) scores shields —
                                        the notice also shows a scoring equation built from that
                                        ship&apos;s own skill numbers: not a generic estimate, and
                                        not the same for every ship sharing the role. It reads as a
                                        weighted list of stats (something like &quot;Attack x1.240 +
                                        Defence x0.615&quot;), the real mix the skill rewards,
                                        worked out from how often the ship&apos;s kit casts its
                                        active skill versus its charged one. Click{' '}
                                        <strong>Use this equation</strong> to substitute those
                                        numbers into that same quantity in the role&apos;s own
                                        formula — the ship keeps its configured role and every other
                                        setting; only what feeds that one quantity changes. Once
                                        applied, the notice says so and offers{' '}
                                        <strong>Stop using this equation</strong> to go back to the
                                        role&apos;s own numbers; nothing re-scores until the next{' '}
                                        <strong>Find optimal gear</strong> run. The applied equation
                                        can also be edited — reweight a stat, add one to fold in a
                                        passive the derivation left out, or remove one — and{' '}
                                        <strong>Restore the derived equation</strong> returns to
                                        exactly the kit&apos;s own numbers.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        A role without a single quantity to replace this way — a
                                        Defender, say, whose formula is built around surviving
                                        rounds rather than one scalable output — shows the finding
                                        but no equation and no button: the kit fact is worth
                                        knowing, but there is nowhere honest to put it in that
                                        role&apos;s scoring, and gearing for the named stat would
                                        usually work against what the role is built for.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        A passive skill&apos;s contribution is never in that
                                        equation. How often a passive fires depends on how the fight
                                        actually goes — how much the ship gets hit, how often a
                                        debuff resists, whether an ally triggers it — not on a fixed
                                        rhythm the way casting an active or charged skill is, so
                                        there is no cast ratio to fold it into. When a passive is
                                        left out, the notice names it directly: the skill&apos;s own
                                        wording and percentage, so nothing about what got skipped,
                                        or why, is hidden. When the active/charged equation adds
                                        nothing the role wasn&apos;t already scoring, there is
                                        nothing for <strong>Use this equation</strong> to change —
                                        if a passive on that same stat was left out, the notice
                                        offers <strong>Write an equation</strong> instead, opening
                                        the same editor empty next to that passive&apos;s wording so
                                        its stat and percentage can be added by hand; if there is no
                                        such passive either, neither button appears.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Buffs</h4>
                                    <p className="text-theme-text">
                                        Add external buffs as tweaks (e.g. Volk&apos;s +30% crit
                                        rate from a commander ability). The scorer inflates the
                                        ship&apos;s stats before optimising, so gear choices reflect
                                        the ship&apos;s true in-combat performance. Percentage-only
                                        stats (crit, crit power, def pen, etc.) receive the buff as
                                        a flat addition; flat stats (attack, HP, defence, etc.)
                                        receive it as a percentage multiplier.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Equipment Constraints</h4>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Ignore currently equipped gear:</strong> When
                                            enabled, the algorithm will only consider gear that
                                            isn&apos;t equipped on other ships.
                                        </li>
                                        <li>
                                            <strong>Ignore unleveled gear:</strong> When enabled,
                                            the algorithm will only consider gear that has been
                                            leveled up. Note: This does not apply to implants as
                                            they don&apos;t have levels.
                                        </li>
                                        <li>
                                            <strong>Use upgraded stats:</strong> When enabled, the
                                            algorithm will consider gear that has been upgraded in
                                            the Upgrade Analysis tab in the Gear page.
                                        </li>
                                        <li>
                                            <strong>Include calibrated gear:</strong> When enabled,
                                            gear calibrated to other ships is included in the
                                            search. On its own it scores that gear at its base stats
                                            — without the calibration bonus, which belongs to the
                                            other ship.
                                        </li>
                                        <li>
                                            <strong>Assume all gear is calibrated:</strong> When
                                            enabled, every calibration-eligible piece (5-6 star,
                                            level 16) is scored as if it were calibrated to this
                                            ship. Without it, an already-calibrated piece competes
                                            against uncalibrated gear while holding a bonus that
                                            gear could equally have, so the optimizer keeps
                                            recommending whatever you calibrated first. The two
                                            calibration options are independent: &quot;Include
                                            calibrated gear&quot; decides what is available, this
                                            one decides how it is scored — with both on, gear
                                            calibrated elsewhere is included and gets the bonus too.
                                            With &quot;Use upgraded stats&quot; on, gear below level
                                            16 is included as well, since it would be eligible once
                                            upgraded. The current configuration is not affected: it
                                            uses only the calibration your gear actually has
                                            (upgraded stats still apply when that option is on), so
                                            the before/after difference includes the gain from
                                            calibrating the suggestion. Suggested pieces needing
                                            calibration are marked; calibration is a limited
                                            resource, so check that the result is one you can
                                            actually afford.
                                        </li>
                                        <li>
                                            <strong>Optimize implants:</strong> When enabled, the
                                            algorithm will also optimize your ship&apos;s implants
                                            (Major and 3 Minor slots). Ultimate implants are not
                                            optimized but will be displayed if equipped. Implants
                                            use the same stat priorities as gear and follow the same
                                            &quot;Ignore equipped&quot; rules.
                                        </li>
                                    </ul>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold">Arena Season Modifiers</h4>
                                    <p className="text-theme-text">
                                        PVP arena seasons apply temporary stat modifiers to ships
                                        based on conditions like faction, rarity, or role (e.g.,
                                        &quot;all epic defenders get +150% HP and +150% DEF&quot;).
                                        When an active arena season exists, you can enable the
                                        &quot;Apply arena modifiers&quot; checkbox to have the
                                        autogear algorithm account for these modifiers when scoring
                                        gear loadouts.
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1 mt-2">
                                        <li>
                                            Modifiers are applied to total stats before scoring —
                                            they shift which gear the algorithm considers optimal.
                                        </li>
                                        <li>
                                            Multiple rules can stack: if a ship matches several
                                            rules, their modifiers are summed per stat.
                                        </li>
                                        <li>
                                            The modified stats are only used for scoring — your
                                            ship&apos;s displayed stats remain unchanged.
                                        </li>
                                        <li>
                                            Arena seasons are managed by admins and expire
                                            automatically when their end date passes.
                                        </li>
                                    </ul>
                                </div>
                            </div>

                            <h3 className="text-xl font-semibold mt-6 mb-2">How It Optimizes</h3>
                            <div className="space-y-4">
                                <div className="card">
                                    <h4 className="font-semibold text-primary">
                                        Genetic Algorithm
                                    </h4>
                                    <p className="text-theme-text">
                                        Every run uses an evolution-inspired approach that maintains
                                        a population of potential solutions and evolves them over
                                        time. It&apos;s particularly good at finding balanced gear
                                        combinations that satisfy multiple requirements.
                                    </p>
                                    <p className="text-theme-text mt-2">
                                        Each run makes three independent passes and keeps the best,
                                        so repeated runs land on the same answer more often. Every
                                        pass also starts from the gear the ship already wears, so
                                        unless hard requirements rule it out, a suggestion never
                                        scores below the current loadout.
                                    </p>
                                </div>
                            </div>

                            <div className="mt-6 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">
                                    Important Notes
                                </h4>
                                <ul className="text-yellow-100 space-y-2">
                                    <li>
                                        The autogear system uses shortcuts to handle the large
                                        number of possible combinations. Results are based on about
                                        30-40k comparisons, so running it multiple times may yield
                                        different optimal solutions.
                                    </li>
                                    <li>
                                        Consider unchecking the &quot;Ignore currently equipped
                                        gear&quot; option if you want to look through all your gear
                                        on other ships aswell. Use it together with the Ship
                                        Equipment Lock to exclude certain ships from this field.
                                    </li>
                                    <li>
                                        For best results, combine autogear suggestions with manual
                                        adjustments in the secondary requirements accordion based on
                                        your specific needs.
                                    </li>
                                </ul>
                            </div>

                            <h3 className="text-xl font-semibold mt-6 mb-2">
                                After running autogear
                            </h3>
                            <p className="text-theme-text">
                                After running autogear, you can see the gear suggestions on the
                                right side of the page, together with an equip all button, a lock
                                equipment button, and an expand gear button.
                                <br />
                                <br />
                            </p>
                            <ul className="list-disc pl-6 space-y-2">
                                <li>
                                    The equip all button will equip all the gear suggestions at
                                    once. If other ships have it equipped, it will ask before
                                    removing it from them.
                                </li>
                                <li>
                                    The lock equipment button will lock the ship currently selected,
                                    to easily continue autogearing other ships.
                                </li>
                                <li>
                                    The expand gear button will expand the gear suggestions to show
                                    the gear pieces as gear cards, so you can see the stats and
                                    bonuses, to easily locate them in game.
                                </li>
                            </ul>

                            <h4 className="text-lg font-semibold mt-6 mb-2">
                                Suggested Next Autogear
                            </h4>
                            <p className="text-theme-text mb-4">
                                After equipping suggestions, a{' '}
                                <span className="text-primary">Suggested Next Autogear</span> panel
                                appears showing ships that may need attention — starred ships with
                                empty slots, and any ships whose gear was just reassigned (donor
                                ships). Click <span className="text-primary">Select</span> on a ship
                                to queue it as the next autogear target, or click{' '}
                                <span className="text-primary">Select All</span> (visible when there
                                are 2 or more suggestions) to load all of them into the queue at
                                once.
                            </p>

                            <h4 className="text-lg font-semibold mt-6 mb-2">Kept Results</h4>
                            <p className="text-theme-text">
                                Your last selection and its results stay on the Autogear page while
                                the browser tab is open, so you can check another page or reload
                                without running again. A new import, signing out or switching
                                profile clears them.
                            </p>

                            <h4 className="text-lg font-semibold mt-6 mb-2">Simulation Results</h4>
                            <p className="text-theme-text">
                                The simulation results will show you a comparison of the gear
                                suggestions, and the current gear on the ship, based on the
                                different goals of the roles. If the ship&apos;s role has an applied
                                equation or is scored with a Custom formula, the numbers shown are
                                computed from that same formula — not the role&apos;s generic one —
                                so the result matches what the gear was actually picked for. A
                                Custom-scored ship shows its{' '}
                                <span className="text-primary">Formula Score</span>, plus Average
                                Damage and/or Effective HP when the formula includes a row for them.
                                <br />
                                <br />
                            </p>
                        </div>

                        <div className="card">
                            <h3 className="text-xl font-semibold mb-2">Teams</h3>
                            <p className="mb-4">
                                Autogear processes ships in the order you select them — the first
                                ship gets first pick of your gear. Once you have selected at least
                                two ships, use <strong>Save Team</strong> to store that ordered
                                selection under a name, and <strong>Add Team</strong> to load it
                                back later. Each ship arrives with whatever role and stat priorities
                                you already saved for it.
                            </p>
                            <ul className="list-disc pl-6 space-y-2">
                                <li>
                                    Team names must be unique. To change a team, delete it and save
                                    again.
                                </li>
                                <li>
                                    Loading a team replaces your current selection, asking first if
                                    ships are already selected.
                                </li>
                                <li>
                                    Ships that have left your fleet are skipped when a team loads,
                                    and the team itself is left untouched.
                                </li>
                                <li>
                                    <span className="text-primary">From encounter:</span> the Add
                                    Team dialog can also load a saved encounter&apos;s ships,
                                    ordered by the turn order you assigned in the formation. Nothing
                                    is saved until you use Save Team, so you can adjust the group
                                    first.
                                </li>
                                <li>
                                    Use the up and down arrows beside each ship to change the order.
                                    The first ship gets first pick of your gear, so the order is
                                    worth getting right.
                                </li>
                                <li>
                                    Reordering a team you loaded saves the new order to that team
                                    automatically. Add, remove or swap a ship and it stops being
                                    that team, so only the order is ever saved this way.
                                </li>
                            </ul>
                        </div>
                    </section>

                    {/* Community Recommendations Section */}
                    <section
                        id="community-recommendations"
                        className="space-y-4 [counter-increment:section]"
                    >
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Community Recommendations
                        </h2>
                        <div className="card space-y-4">
                            <p className="text-theme-text">
                                The community recommendations system allows players to share their
                                autogear configurations with others.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Viewing Recommendations
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        When you select a ship, every community build shared for
                                        that ship is listed, grouped by implant relevance first and
                                        then ordered by your chosen sort within each group
                                    </li>
                                    <li>
                                        Builds tagged for the ultimate implant you have equipped
                                        come first, untagged (generic) builds come next, and builds
                                        tagged for a different implant stay visible at the bottom
                                    </li>
                                    <li>
                                        Click a build to expand its full configuration — role, stat
                                        priorities, gear sets, stat bonuses, fleet buffs and implant
                                        settings
                                    </li>
                                    <li>
                                        Sort by top rated or newest, and see each build&apos;s refit
                                        level
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Sharing Your Build
                                </h4>
                                <ol className="text-theme-text list-decimal pl-4 space-y-1">
                                    <li>
                                        Configure your autogear settings (role, stat priorities,
                                        gear sets, stat bonuses, fleet buffs, implant settings, an
                                        applied equation) — a Custom-mode formula can be shared
                                        whether it&apos;s started from a role or built entirely from
                                        scratch, and a build using Crit Multiplier can be shared too
                                    </li>
                                    <li>
                                        Click &quot;Share your build&quot; to open the share form —
                                        it previews exactly what will be published
                                    </li>
                                    <li>
                                        Add a descriptive title (e.g., &quot;High Crit DPS
                                        Build&quot;)
                                    </li>
                                    <li>Optionally add a description explaining your strategy</li>
                                    <li>
                                        Check &quot;Tag this build for [your ultimate implant]&quot;
                                        if your build is implant-specific — it stays visible to
                                        everyone, but sorts to the top for players with that implant
                                        equipped
                                    </li>
                                    <li>Click &quot;Share&quot; to publish</li>
                                </ol>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Voting</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Click &quot;Helpful&quot; or &quot;Not Helpful&quot; to vote
                                        on recommendations
                                    </li>
                                    <li>Your votes help surface the best builds for each ship</li>
                                    <li>Sign in required to vote or share</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Applying a Build
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Click &quot;Apply to autogear&quot; on an expanded build to
                                        copy it into your configuration for that ship
                                    </li>
                                    <li>
                                        It replaces role, stat priorities, gear sets, stat bonuses,
                                        fleet buffs, implant settings and an applied equation
                                    </li>
                                    <li>
                                        Your own preferences are never changed: ignore equipped,
                                        ignore unleveled, use upgraded stats, complete sets,
                                        calibration and arena modifiers all stay as you set them
                                    </li>
                                    <li>
                                        You are asked to confirm whenever applying would overwrite
                                        an existing configuration
                                    </li>
                                    <li>
                                        Builds shared before fleet buffs and implant settings were
                                        captured carry role, stat priorities, gear sets and stat
                                        bonuses only
                                    </li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Pro Tips</h4>
                                <ul className="text-blue-100 space-y-2">
                                    <li>
                                        Use descriptive titles that highlight the build&apos;s
                                        purpose (e.g., &quot;Arena Speed Build&quot; or &quot;Vault
                                        Tank Build&quot;)
                                    </li>
                                    <li>
                                        When your build relies on a specific ultimate implant, tag
                                        it so it sorts to the top for players who have that implant
                                        equipped
                                    </li>
                                    <li>
                                        Check community recommendations before running autogear to
                                        see what works for other players
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Engineering Stats Section */}
                    <section
                        id="engineering-stats"
                        className="space-y-4 [counter-increment:section]"
                    >
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Engineering Stats
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Ship Type Bonuses</h3>
                            <p className="text-theme-text">
                                The Engineering Stats page allows you to manage per-ship-type
                                engineering bonuses that apply to all ships of that type in your
                                fleet. The page has three tabs: Engineering Stats, Preview Upgrade,
                                and Optimizer.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Engineering Stats Tab
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Set engineering bonuses for each ship type</li>
                                    <li>Bonuses automatically apply to all ships of that type</li>
                                    <li>Import engineering data from game exports</li>
                                    <li>Edit bonuses for Attack, Defense, HP, and other stats</li>
                                    <li>
                                        Engineering bonuses are factored into autogear calculations
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Preview Upgrade Tab
                                </h4>
                                <p className="text-theme-text mb-2">
                                    See how investing in engineering upgrades will affect your ships
                                    before spending resources:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Select a ship and role to analyze</li>
                                    <li>Choose which engineering stat to preview upgrading</li>
                                    <li>See current stats vs. stats after the upgrade</li>
                                    <li>
                                        View simulation results showing DPS, survivability, and
                                        other role-specific metrics
                                    </li>
                                    <li>
                                        Helps decide which engineering stats to prioritize for each
                                        role
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Optimizer Tab</h4>
                                <p className="text-theme-text">
                                    The <strong>Optimizer</strong> tab recommends the most impactful
                                    engineering upgrades for your token budget. It scores each
                                    possible next-level upgrade by the average % score improvement
                                    it would give your starred ships of that role, divided by the
                                    token cost. The ranked queue shows you exactly where to spend
                                    for maximum fleet impact.
                                </p>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tip</h4>
                                <p className="text-yellow-100">
                                    Keep your engineering stats up to date by importing fresh game
                                    data regularly. Use the Preview Upgrade tab to make informed
                                    decisions about where to invest your engineering points.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Loadouts Section */}
                    <section id="loadouts" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Loadouts
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Save and Manage Ship Configurations
                            </h3>
                            <p className="text-theme-text">
                                Loadouts allow you to save ship configurations for easy switching
                                between different gear setups and team compositions.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Individual Loadouts
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Save current gear configuration for a ship</li>
                                    <li>Create multiple loadouts per ship</li>
                                    <li>
                                        Name loadouts for different purposes (Arena, Vault, etc.)
                                    </li>
                                    <li>Quick restore to saved configuration</li>
                                    <li>Compare loadout stats side-by-side</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Team Loadouts</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Save entire team compositions</li>
                                    <li>Store gear configuration for all ships in a team</li>
                                    <li>Perfect for Arena, Vault, or Faction Ops setups</li>
                                    <li>Restore entire team with one click</li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tips</h4>
                                <ul className="text-yellow-100 space-y-2">
                                    <li>
                                        Create separate loadouts for different content types (Arena,
                                        Vault, Faction Ops)
                                    </li>
                                    <li>
                                        Use descriptive names to easily identify loadout purposes
                                    </li>
                                    <li>
                                        Update loadouts after major gear upgrades: edit one and tick
                                        &quot;Replace the saved gear&quot; to save what the ship
                                        wears now
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Ship Database Section */}
                    <section id="ship-database" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Ship Database
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Browse All Ships</h3>
                            <p className="text-theme-text">
                                The Ship Database provides a comprehensive reference for all ships
                                available in Starborne Frontiers.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>View base stats for all ships at level 60</li>
                                    <li>Filter by faction, ship type, rarity, and affinity</li>
                                    <li>
                                        Filter by skill targeting — &quot;Target&quot; (target
                                        selection: Front, Back, Skip, All, Self, Allies, Other
                                        Allies) and &quot;Pattern&quot; (AoE pattern shape)
                                    </li>
                                    <li>
                                        Search ships by name or targeting terms (e.g.
                                        &quot;cone&quot; or &quot;backline&quot;)
                                    </li>
                                    <li>Sort by various stats</li>
                                    <li>View detailed ship information including abilities</li>
                                    <li>
                                        Access ship leaderboards to see top-performing
                                        configurations
                                    </li>
                                </ul>
                                <p className="text-theme-text mt-4">
                                    Ships can have up to three passive skills: first passive
                                    (unlocked at lower ranks), second passive (unlocked at higher
                                    ranks), and third passive (available on newest ships).
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Implant Database
                                </h4>
                                <p className="text-theme-text mb-2">
                                    Similar to the Ship Database, the Implant Database lets you
                                    browse all available implants:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>View all Minor, Major, and Ultimate implants</li>
                                    <li>Filter by implant type and slot</li>
                                    <li>See detailed implant effects and descriptions</li>
                                    <li>Compare implant stats and bonuses</li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Use Cases</h4>
                                <ul className="text-blue-100 space-y-2">
                                    <li>Research ships before acquisition</li>
                                    <li>Compare stats across factions and types</li>
                                    <li>Plan future team compositions</li>
                                    <li>Learn about ship abilities and synergies</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Effect Index Section */}
                    <section id="effect-index" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Effect Index
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Browse All Buffs, Debuffs, and Effects
                            </h3>
                            <p className="text-theme-text">
                                The Effect Index provides a comprehensive reference of all buffs,
                                debuffs, and effects in the game. Use the search bar to find
                                specific effects or filter by type.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Search effects by name, type, or description</li>
                                    <li>Filter by type: buffs, debuffs, or effects</li>
                                    <li>Sort effects alphabetically</li>
                                    <li>Color-coded badges for quick identification</li>
                                    <li>Over 155 effects catalogued</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Effect Types</h4>
                                <div className="space-y-3 text-theme-text">
                                    <div>
                                        <span className="text-green-400 font-semibold">Buffs:</span>{' '}
                                        Positive effects that enhance your ship&apos;s capabilities
                                        (e.g., Attack Up, Defense Up, Speed Up)
                                    </div>
                                    <div>
                                        <span className="text-red-400 font-semibold">Debuffs:</span>{' '}
                                        Negative effects applied to enemy ships that reduce their
                                        effectiveness (e.g., Attack Down, Corrosion, Stasis)
                                    </div>
                                    <div>
                                        <span className="text-blue-400 font-semibold">
                                            Effects:
                                        </span>{' '}
                                        Utility effects that modify gameplay mechanics (e.g.,
                                        Cleanse, Purge, Charge Manipulation)
                                    </div>
                                </div>
                            </div>

                            <div className="mt-4 p-4 bg-green-900/50 border border-green-700">
                                <h4 className="font-semibold text-green-200 mb-2">Pro Tip</h4>
                                <p className="text-green-100">
                                    Use the Effect Index as a quick reference during battles to
                                    understand what status effects are doing. Search for keywords
                                    like &quot;hacking&quot; or &quot;security&quot; to find effects
                                    that interact with specific stats.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Squad Leaders Section */}
                    <section id="squad-leaders" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Squad Leaders
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Faction Squad Leaders and Their Bonuses
                            </h3>
                            <p className="text-theme-text">
                                Each faction has three squad leaders — one rare, one epic, and one
                                legendary — and each leader grants fleet-wide bonuses to that
                                faction&apos;s units. A leader has three upgrade steps (I, II, III)
                                whose bonuses are cumulative: a leader upgraded to step III has all
                                three steps active at once.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Browse every faction&apos;s three squad leaders</li>
                                    <li>Filter by faction and rarity</li>
                                    <li>Search by leader name or effect text</li>
                                    <li>See each step&apos;s effects laid out I / II / III</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Reading Effects</h4>
                                <div className="space-y-3 text-theme-text">
                                    <div>
                                        <span className="text-green-400 font-semibold">
                                            Ally bonuses:
                                        </span>{' '}
                                        Stat increases and combat modifiers granted to your own
                                        faction&apos;s units (e.g., +8% Attack, shield each round).
                                    </div>
                                    <div>
                                        <span className="text-red-400 font-semibold">
                                            Enemy effects:
                                        </span>{' '}
                                        Reductions applied to enemy units (e.g., lower Defence or
                                        Security, reduced enemy repair output).
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* Leaderboards Section */}
                    <section id="leaderboards" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Leaderboards
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Ship Performance Rankings
                            </h3>
                            <p className="text-theme-text">
                                Leaderboards showcase the highest-scoring ship configurations for
                                each ship type across all users.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>View top configurations for any ship</li>
                                    <li>See role-specific scores (Attacker, Defender, etc.)</li>
                                    <li>Compare your ship performance against community leaders</li>
                                    <li>
                                        <strong>Relative scores:</strong> Visual bars show how each
                                        entry compares to the top score
                                    </li>
                                    <li>View gear, implants, and stats of top performers</li>
                                    <li>Filter by specific ship roles</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    How to Access Leaderboards
                                </h4>
                                <ol className="text-theme-text list-decimal pl-4 space-y-1">
                                    <li>Go to Ship Database</li>
                                    <li>Click on any ship card</li>
                                    <li>Click the &quot;View Leaderboard&quot; button</li>
                                </ol>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tip</h4>
                                <p className="text-yellow-100">
                                    Study top leaderboard entries to discover optimal gear
                                    combinations, set bonuses, and stat distributions for your
                                    ships. The relative score bars help you quickly identify how
                                    competitive your build is.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Lore Section */}
                    <section id="lore" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Lore
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Ship Bios and World Lore</h3>
                            <p className="text-theme-text">
                                The Lore page provides immersive storytelling with ship biographies,
                                character quotes, and world lore articles. Two tabs let you explore
                                ship bios and world lore separately, with full-text search across
                                both.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Ship Bios Tab</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Browse biographies for 149 ships</li>
                                    <li>Read character quotes and author information</li>
                                    <li>Search ships by name, faction, or bio content</li>
                                    <li>
                                        Quick links to ship details and databases from bio cards
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">World Lore Tab</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Read 30 articles about the game world and universe</li>
                                    <li>Explore lore directly from starborne.com</li>
                                    <li>Search lore articles by title and content</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Audio Reader</h4>
                                <p className="text-theme-text mb-2">
                                    The lore page includes a text-to-speech audio reader. Use{' '}
                                    <strong>Play All</strong> in the toolbar to listen through all
                                    entries in the current tab hands-free, or the play button on any
                                    card to hear a single entry. Playback uses the browser&apos;s
                                    built-in speech synthesis (prefers the Microsoft Michelle Online
                                    voice on Windows).
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Cross-Tab Search
                                </h4>
                                <p className="text-theme-text">
                                    The search bar works across both tabs. When you search, results
                                    from the other tab appear below with a separate section header,
                                    making it easy to find related content across ship bios and
                                    world lore.
                                </p>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Use Cases</h4>
                                <ul className="text-blue-100 space-y-2">
                                    <li>
                                        Discover the story and background behind your favorite ships
                                    </li>
                                    <li>
                                        Understand the game world and universe lore while away from
                                        the game
                                    </li>
                                    <li>
                                        Use the audio reader to learn lore hands-free during
                                        commutes or downtime
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Classified Archive Section */}
                    <section id="classified" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Classified Archive
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Terminal Interface</h3>
                            <p className="text-theme-text">
                                The Classified Archive (<code>/classified</code>) is a hidden
                                terminal interface containing encrypted lore fragments. Navigate and
                                decrypt them to uncover backstory and hidden transmissions.
                            </p>

                            <div className="space-y-4">
                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">Navigation</h4>
                                    <ul className="text-theme-text space-y-1 list-disc list-inside">
                                        <li>
                                            <strong>↑ / ↓ arrow keys</strong> — move the cursor
                                            between fragments on the index screen
                                        </li>
                                        <li>
                                            <strong>Enter or click</strong> — open the selected
                                            fragment
                                        </li>
                                        <li>
                                            <strong>ESC</strong> — return to the index from a
                                            fragment detail; from the index, ESC navigates home
                                        </li>
                                        <li>
                                            <strong>Mouse hover</strong> — moves the cursor to the
                                            hovered row
                                        </li>
                                    </ul>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">Decryption</h4>
                                    <p className="text-theme-text">
                                        Each fragment requires an authorisation code. Enter the
                                        correct code to start the decrypt sequence — a progress bar
                                        counts to 100% and the lore text fades in. Once decrypted, a
                                        fragment can be re-read at any time without re-entering the
                                        code. Decrypt all 4 fragments to reveal a final
                                        transmission.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </section>

                    <section id="arcade" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Arcade
                        </h2>
                        <div className="card space-y-4">
                            <p className="text-theme-text">
                                The Arcade (<code>/arcade</code>) has two games you fly with the
                                ships of your fleet: <strong>Frontier Assault</strong>, a 3D space
                                shooter, and <strong>Synthwave Run</strong>, a lane runner. Each has
                                its own leaderboard. In the synthwave theme you can also click the
                                fighter flying over the background to start Synthwave Run from any
                                page.
                            </p>
                            <h3 className="text-xl font-semibold">Frontier Assault</h3>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">The run</h4>
                                <p className="text-theme-text">
                                    Pick a ship in the hangar; two more from your fleet fly with
                                    you. A run goes through five sectors, each with its own enemies
                                    and dangers: Neon Frontier, Shattered Belt, Armada Graveyard,
                                    Event Horizon and Crimson Storm. After each one you choose one
                                    of three upgrades, named after gear sets; some work better
                                    together, as their cards say. Past the fifth sector the run
                                    starts over, harder each time, until your hull gives out. A run
                                    you leave between sectors waits in the hangar: Continue picks it
                                    up once.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Bosses</h4>
                                <p className="text-theme-text">
                                    Every sector ends with a boss, one of the game&apos;s own ships.
                                    Four weapons on its hull keep up its shield, and each has an
                                    attack of its own: destroy a weapon and that attack is gone, so
                                    the order is up to you. The names at the top of the screen show
                                    which are left. With all four gone its core lies open. When its
                                    hull runs low the lights go out and it fights harder.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Contracts</h4>
                                <p className="text-theme-text">
                                    From the second sector on, two gates stand at the start. The
                                    white one leads into the sector as it is. The amber one is a
                                    contract: the sector gets harder in the way its label says, its
                                    points are worth more by the number beside its name, and a rare
                                    upgrade waits at the end.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Flying</h4>
                                <ul className="text-theme-text space-y-1 list-disc list-inside">
                                    <li>
                                        <strong>Mouse, arrow keys, WASD, or drag a finger</strong> —
                                        steer and aim. Your cannons fire by themselves
                                    </li>
                                    <li>
                                        <strong>Hold the left button or Space</strong> — paint
                                        targets, and let go to launch a missile at each. On a touch
                                        screen a finger paints while it is down, and the missiles
                                        leave by themselves
                                    </li>
                                    <li>
                                        <strong>
                                            Right button, Q, or a tap with a second finger
                                        </strong>{' '}
                                        — barrel roll. For a moment nothing hurts you, and shots
                                        close to you bounce back. Turn one back at the very last
                                        instant and you <strong>counter</strong>: time slows and a
                                        free salvo goes to whoever fired
                                    </li>
                                    <li>
                                        <strong>E</strong>, or the button in the corner — use your
                                        ability once it is charged
                                    </li>
                                    <li>
                                        <strong>P or Esc</strong> — pause; <strong>M</strong> —
                                        toggle music and sound effects
                                    </li>
                                    <li>
                                        <strong>Gamepad</strong> — left stick to steer, A or the
                                        right trigger to paint, B or a shoulder button to roll, X or
                                        Y for the ability, Start to pause
                                    </li>
                                </ul>
                                <p className="text-theme-text mt-2">
                                    Everything in acid green hurts you; everything in ice blue is
                                    yours. The settings in the hangar and the pause screen cover
                                    volume, sensitivity, graphics quality, launching missiles
                                    automatically and softer flashes.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Abilities</h4>
                                <p className="text-theme-text mb-2">
                                    Your ship&apos;s role decides its ability and a small bonus. Its
                                    level, stats and gear make no difference, so every pilot
                                    competes on equal terms.
                                </p>
                                <ul className="text-theme-text space-y-1 list-disc list-inside">
                                    {Object.values(ABILITIES).map((ability) => (
                                        <li key={ability.kind}>
                                            <strong>{ability.name}</strong> ({ability.role}) —{' '}
                                            {ability.description} Bonus: {ability.perk}.
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Scoring</h4>
                                <p className="text-theme-text">
                                    Kills in quick succession raise your multiplier, up to x8; each
                                    hit you take costs one step. One salvo that takes out several
                                    enemies pays more for each, letting a shot pass close by earns
                                    graze points, and flying through a string of rings pays more
                                    ring by ring. Bosses pay a bonus for a fast kill.
                                </p>
                            </div>
                            <h3 className="text-xl font-semibold">Synthwave Run</h3>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">
                                    Best run and leaderboard
                                </h4>
                                <p className="text-theme-text">
                                    The Arcade page shows your best run: score, distance, credits
                                    and rank. The leaderboard is ranked by score and shows the
                                    distance and credits of each pilot&apos;s best-score run.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Choosing a ship</h4>
                                <p className="text-theme-text">
                                    If you have ships in your fleet, a run starts on a ship select
                                    screen. Search by name or filter by faction, browse with
                                    Previous / Next, the Left / Right keys or a sideways swipe, and
                                    press Launch or Enter. The select screen and duels show each
                                    ship&apos;s official 3D model, with its portrait while the model
                                    loads or if it cannot be shown. In flight you fly that model;
                                    until it is ready you fly the neon fighter tinted in the
                                    ship&apos;s faction colour. Your last choice is listed first
                                    next time, and Retry keeps the same ship. With an empty fleet,
                                    signed in or not, the select screen offers every ship in the
                                    game, flown bare: no gear, implants, refits or engineering.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">
                                    Checkpoint challenges
                                </h4>
                                <p className="text-theme-text">
                                    With at least two other ships with gear equipped in your fleet,
                                    the first checkpoint appears 200 to 400 metres in, then one
                                    every 300 to 700 metres. Two of the three lanes hold a gate
                                    showing the portrait of a random geared ship from your hangar;
                                    the third lane is free and skips the challenge. Your flown ship
                                    always takes the challenge, with full gear and engineering on
                                    both sides, and every challenge lasts at most 5 rounds. Both
                                    gates of a row share one challenge type:
                                </p>
                                <ul className="text-theme-text space-y-1 list-disc list-inside mt-2">
                                    <li>
                                        <strong>1v1</strong> — a simulator duel against the gate
                                        ship. The winner is the last ship standing, or the one with
                                        more HP left after 5 rounds.
                                    </li>
                                    <li>
                                        <strong>DPS</strong> — a race: your ship and the gate ship
                                        each attack the Damage Calculator&apos;s default enemy for 5
                                        rounds. More damage dealt wins.
                                    </li>
                                    <li>
                                        <strong>HEAL</strong> — a race: each ship heals under the
                                        Healing Calculator&apos;s default enemy for 5 rounds. More
                                        healing done wins.
                                    </li>
                                    <li>
                                        <strong>TANK</strong> — a race: each ship takes a
                                        10,000-attack attacker for 5 rounds. It ends as soon as one
                                        ship is destroyed, and the survivor wins; otherwise more HP
                                        left wins.
                                    </li>
                                    <li>
                                        <strong>3v3</strong> — you and two random geared ships from
                                        your fleet against the three ships on the gate. Each team
                                        stands on a small seven-hex grid, its three ships on random
                                        cells that are the same every time for that checkpoint. The
                                        last team standing wins, or the one with more total HP left
                                        after 5 rounds. It only appears when your fleet has at least
                                        eight other geared ships.
                                    </li>
                                </ul>
                                <p className="text-theme-text mt-2">
                                    A DPS or HEAL race ends early once both ships are done: the
                                    enemy has fallen in a DPS race, or the ship was destroyed in a
                                    HEAL race. On equal figures, the earlier kill wins a DPS race
                                    and the later destruction wins a HEAL race. Anything still level
                                    is a draw, as is a 1v1 or 3v3 where both sides fall in the same
                                    round or finish with equal HP; a draw brings no reward and no
                                    penalty. As a checkpoint row comes into view, time slows down
                                    for about two seconds: a banner names the challenge and what is
                                    at stake (and, for 3v3, your two allies), and a card over each
                                    gate shows the rivals&apos; portraits, names and roles. You can
                                    still steer, jump and duck while it is slowed. The stakes are{' '}
                                    <strong>Win or die</strong> (a win adds 500 points, a loss ends
                                    the run unless a shield absorbs it),{' '}
                                    <strong>Credits on the line</strong> (win 25 credits, or lose a
                                    quarter of yours) or <strong>Power-up</strong> (a win grants a
                                    shield or a magnet).
                                </p>
                                <p className="text-theme-text mt-2">
                                    A 1v1 or 3v3 replays turn by turn: each ship shows its hull,
                                    shield and charge, its active buffs and debuffs, the damage,
                                    misses and repairs each turn lands, and a banner when it fires
                                    its charged skill. A 3v3 shows both grids facing each other,
                                    each ship on its hex, with buff and debuff counts (hover for the
                                    names). A race fills a bar for each ship round by round with its
                                    damage dealt, healing done or HP left, then stamps WIN, LOSE or
                                    DRAW. Press Space or click to skip the replay. The result shows
                                    briefly (Space or a click moves on at once), then the run
                                    resumes after a 3-2-1 countdown. A challenge that ends the run
                                    closes as soon as its replay does, and your ship explodes.
                                    Flying a bare ship from an empty fleet, the gates hold random
                                    bare ships instead, and every ship uses base stats only.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Controls</h4>
                                <ul className="text-theme-text space-y-1 list-disc list-inside">
                                    <li>
                                        <strong>Left / Right, A / D, swipe sideways</strong> —
                                        change lane
                                    </li>
                                    <li>
                                        <strong>Up, W, Space, swipe up</strong> — jump over lasers
                                    </li>
                                    <li>
                                        <strong>Down, S, swipe down</strong> — duck through the gap
                                        under raised blocks
                                    </li>
                                    <li>
                                        <strong>Down in mid-air</strong> — drop straight to the
                                        ground and duck; you clear nothing on the way down.{' '}
                                        <strong>Up while ducking</strong> — jump at once
                                    </li>
                                    <li>
                                        A jump or duck pressed a moment too early, while the
                                        previous one is still running, is remembered for 0.15
                                        seconds and happens as soon as it can
                                    </li>
                                    <li>
                                        <strong>P</strong> — pause; <strong>M</strong> — toggle the
                                        synthwave music and the crash sound, which start on by
                                        default (your choice is remembered); <strong>Esc</strong> —
                                        quit
                                    </li>
                                </ul>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Scoring</h4>
                                <p className="text-theme-text">
                                    Score is metres flown plus 10 points per credit, plus duel and
                                    near-miss bonuses. Walls can only be dodged by changing lane,
                                    and raised blocks are too tall to jump. A shield absorbs one
                                    hit; a magnet collects credits from the neighbouring lanes for 8
                                    seconds. A jump carries you over credits and power-ups at its
                                    height, but you still collect them just after take-off and as
                                    you land; an active magnet pulls in credits at any height. Your
                                    personal best is saved in this browser. When a run ends your
                                    ship explodes and a YOU DIED screen shows before your score;
                                    press Space, Enter or click to go straight to the score.
                                </p>
                                <p className="text-theme-text mt-2">
                                    <strong>Near misses.</strong> Dodging at the last moment pays
                                    bonus points: change lane, or start the jump or duck that clears
                                    an obstacle, within 0.2 seconds of reaching it. Near misses
                                    chain: the first pays 25, the next 50, and so on up to 150 each.
                                    The chain ends when a row of obstacles passes without a near
                                    miss, or when a hit breaks your shield. The game-over screen
                                    shows your best chain and the points near misses earned.
                                </p>
                                <p className="text-theme-text mt-2">
                                    <strong>Credit streak.</strong> Collect every credit of two
                                    trails in a row and each credit after that counts double, shown
                                    by x2 beside your credits. Missing a credit, or a whole trail,
                                    ends the streak. Power-ups in a trail do not count, and duel
                                    credits are never doubled.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Scenery</h4>
                                <p className="text-theme-text">
                                    Every 1,000 metres the run enters a new zone, and the sky, sun,
                                    grid, barriers and speed lines fade into its colours: Sunset,
                                    Neon Night, Red Alert and Ice, then Sunset again. A banner under
                                    your score names each zone as it starts. While the music plays,
                                    the grid and the sun&apos;s glow pulse on the beat. Near top
                                    speed the speed lines stretch out and a pink and cyan fringe
                                    lines the screen edges, and the screen shakes when your shield
                                    breaks. With reduced motion turned on in your system settings
                                    there is no shake and the sun&apos;s glow does not swell on the
                                    beat.
                                </p>
                            </div>
                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Leaderboard</h4>
                                <p className="text-theme-text">
                                    Anyone can join the leaderboard. Signed-in players are ranked by
                                    their best score. Without an account, choose Join as a guest
                                    after a run and pick a name; guest scores carry a GUEST tag and
                                    stay tied to that browser, and signing in lets you use your
                                    account name instead. The first time you finish a run without a
                                    username you are asked to choose one; it is shared with your
                                    profile. Scores always count for your main account, even while
                                    an alt profile is active. The top three pilots stand on a podium
                                    above the table, and your own place is tagged YOU. Each best
                                    score shows the ship it was flown with, its pilot portrait
                                    beside the name; runs in the neon fighter show no ship, and
                                    neither do scores set before this update.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Calculators Section */}
                    <section id="calculators" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Calculators
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Advanced Combat Calculators
                            </h3>
                            <p className="text-theme-text">
                                Various specialized calculators to analyze and optimize combat
                                performance.
                            </p>

                            <div className="space-y-4">
                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        DPS Calculator
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        A time-to-kill tool: simulate one or more ship
                                        configurations against a real enemy ship, factoring in
                                        attack, crit rate, crit damage, and defense penetration.
                                        Under Enemy Target you can pick an actual ship &mdash;
                                        filling its stats and skills from game data &mdash; or set
                                        them by hand (defense, HP, security, speed, attack, crit,
                                        crit damage, hacking, defense and shield penetration,
                                        affinity, type, buffs/debuffs). Once its HP reaches 0 the
                                        fight ends on that round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            The enemy can fight back:
                                        </span>{' '}
                                        it takes its own turns, and its attack defaults to 0 so a
                                        comparison stays a clean measure of your output &mdash; your
                                        ship cannot be worn down or killed. Give the enemy an attack
                                        value and it starts hitting you, which is what lets ships
                                        built around being hit &mdash; counterattacks, reflects and
                                        on-hit triggers &mdash; contribute their real damage. Those
                                        effects cannot fire while its attack is 0, and your ship can
                                        be destroyed once it is not, which ends the run.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Board slots:</span> each
                                        config and each team ship picks the slot it fights from
                                        (column 4 is the front), which affects targeting patterns
                                        and adjacency. Two team ships cannot share a slot &mdash;
                                        choosing an occupied one swaps them. Separate configs may
                                        share a slot, since each is simulated on its own.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Buffed stats:</span> the crit
                                        multiplier and the average buffed attack/crit shown for each
                                        config are read from the simulation itself, averaged over
                                        every turn your ship takes &mdash; so a buff that only lands
                                        halfway through the fight counts for the part of the fight
                                        it was up, and an extra action counts as the extra turn it
                                        is. Hovering a simulated round in the chart also lists what
                                        each side still carries at the end of that round, which is
                                        what makes an expired or cleansed effect visibly disappear.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Rounds to Kill & Ranking:
                                        </span>{' '}
                                        Each config reports either{' '}
                                        <span className="font-semibold">
                                            &quot;Killed in N rounds&quot;
                                        </span>{' '}
                                        when it destroys the target within the configured round
                                        window, or{' '}
                                        <span className="font-semibold">
                                            &quot;Survived (X% HP left)&quot;
                                        </span>{' '}
                                        when the target outlasts it. Total damage and average
                                        damage/round remain visible as secondary detail. When
                                        comparing multiple configs, they are ranked by fastest kill
                                        first (ties broken by higher total damage), then by lowest
                                        remaining target HP% among configs that don&apos;t secure
                                        the kill. The cumulative damage chart marks the round each
                                        config&apos;s line empties the target&apos;s HP pool.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Ship Skills & Ability Editor:
                                        </span>{' '}
                                        Each ship has three skill slots &mdash; Active, Charged, and
                                        Passive &mdash; that you configure through per-skill ability
                                        editor modals. When you select a ship, its abilities are
                                        auto-filled from the skill text with all components: base
                                        damage, secondary damage, conditional scaling, charge gain,
                                        DoTs, DoT extensions, DoT detonations,
                                        accumulate-and-detonate debuffs (e.g. Echoing Burst), and
                                        buffs/debuffs. All fields are fully editable. Re-selecting a
                                        different ship into a slot rebuilds that ship&apos;s
                                        abilities from its skill text, replacing any manual edits.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        When you select a ship, the calculator automatically
                                        populates skill damage multipliers from your ship&apos;s
                                        skill data. The &quot;Start Charged&quot; checkbox is also
                                        automatically enabled if your selected ship&apos;s skill has
                                        the Start Charged property.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Skill Damage Multipliers:
                                        </span>{' '}
                                        If your ship has skills that deal damage based on specific
                                        stats (e.g., ATTACK, DEFENCE, HACKING), those multipliers
                                        are auto-filled.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Secondary Stat-Based Damage:
                                        </span>{' '}
                                        Ships like Chakara (&quot;+80% of Defense&quot;) and
                                        Lodolite (&quot;+10% of max HP&quot;) deal extra damage
                                        equal to a percentage of their Defense or max HP stat.
                                        Malvex, Quixilver, and FrontLine instead scale off their own
                                        current Shield pool at the moment they attack &mdash; zero
                                        if they haven&apos;t gained any Shield yet. This is
                                        auto-detected from the skill text and shown as an editable
                                        field in each skill row. The secondary damage is added to
                                        the base hit before crit and defense reduction, and scales
                                        with Defense Up / HP buffs (or, for the Shield basis, with
                                        the ship&apos;s live Shield pool).
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Shield Strip:</span> APEX,
                                        Laika, and Malvex remove a percentage of the target&apos;s
                                        current Shield on cast (e.g. &quot;removes 30% of the enemy
                                        Shield&quot;), separate from Lodolite&apos;s legendary refit
                                        that fully strips a purged enemy&apos;s Shield.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Conditional Scaling Damage:
                                        </span>{' '}
                                        Some attackers gain bonus damage that scales with a count,
                                        such as &quot;+20% per adjacent ally&quot; or &quot;+15% per
                                        debuff on the enemy&quot;. When the count derives from your
                                        buffs or the enemy&apos;s debuffs, it is tallied
                                        automatically each round; other conditions take a manual
                                        count. Auto-detected from skill text and editable per skill
                                        row.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Condition Thresholds:</span>{' '}
                                        Effects gated on a count — &quot;if the target has 3 or more
                                        debuffs&quot;, &quot;if this unit has no debuffs&quot; —
                                        fire only when the count actually meets the threshold,
                                        rather than on the first buff or debuff. Auto-detected from
                                        skill text and editable per condition (at least / at most /
                                        exactly N). Self buff and enemy debuff counts are tallied
                                        from sim state; enemy buff and self debuff counts default to
                                        zero under the single-target DPS assumptions.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Random Rolls:</span> Crits,
                                        debuff and DoT landing (hacking against security), and
                                        chance-based DoT extensions are each rolled at their stated
                                        rate every time the calculator runs, so two runs of the same
                                        setup can differ a little. A 70% crit rate crits about 70%
                                        of the time over a long fight, with natural variance round
                                        to round. Rounds where a crit lands show a{' '}
                                        <span className="font-semibold">Crit</span> badge in the
                                        chart tooltip. Attacks marked &quot;cannot critically
                                        hit&quot; never crit and consume no crit chance.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Hard Condition Gates:</span>{' '}
                                        Conditions on damage, additional stat-based damage, DoTs,
                                        DoT detonations, and accumulate-and-detonate abilities now
                                        gate — if the condition is not met in a given round, that
                                        component contributes nothing. &quot;Below X% HP&quot; and
                                        scaling conditions that require a non-zero count also gate
                                        strictly: damage gated on &quot;per enemy debuff&quot; deals
                                        nothing when the enemy has zero debuffs that round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Derived Enemy HP:</span>{' '}
                                        Enemy HP percentage declines as cumulative damage
                                        accumulates against the configured enemy HP pool, so
                                        execute-style &quot;below X% HP&quot; gates switch on
                                        mid-fight at the correct round rather than always passing or
                                        always failing. Since the target is destructible, reaching
                                        0% HP ends the simulation on that round instead of
                                        continuing on to the full configured window.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Enemy-Applied Stat Debuffs:
                                        </span>{' '}
                                        Debuffs that reduce crit rate, crit power, speed, hacking or
                                        security now take effect when the{' '}
                                        <span className="text-primary">opposing side</span> inflicts
                                        them, not only when a ship debuffs itself. Previously these
                                        five families landed and displayed correctly but changed
                                        nothing at all. So an enemy Speed Down really does push your
                                        ship later in the turn order, a Crit Rate Down really does
                                        stop a ship critting (except a ship whose attacks always
                                        critically hit, such as Tormenter, which crits every attack
                                        even at an affinity disadvantage), and Hacking/Security Down
                                        really do move how often debuffs land. Where a ship carries
                                        its own instance of the same debuff family, the{' '}
                                        <span className="text-primary">stronger one wins</span> —
                                        the two never add together.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Ability Execution Order:
                                        </span>{' '}
                                        Abilities within a skill are executed in the same order they
                                        appear in the skill text, matching the game. This means a
                                        DoT inflicted early in a skill can satisfy a later
                                        ability&apos;s &quot;enemy has a debuff&quot; condition in
                                        the same round. You can reorder abilities with the up/down
                                        buttons in the skill editor.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            &quot;Most Buffs&quot; / &quot;Highest Attack&quot;
                                            Targeting:
                                        </span>{' '}
                                        Effects that pick an enemy by a fleet-wide rule — Rhodium
                                        and Lodolite purge{' '}
                                        <span className="text-primary">the most-buffed enemy</span>,
                                        Selenite debuffs the highest-attack one, Chakara hits the
                                        fastest — only ever consider{' '}
                                        <span className="text-primary">living</span> ships. A
                                        destroyed ship keeps the buffs it died holding, so before
                                        this it could keep winning the &quot;most buffs&quot; count
                                        and the purge landed on the wreck. If every buffed enemy is
                                        dead, the effect simply does nothing. Note that Stealth does
                                        not hide a ship from these effects: it hides a ship from
                                        being chosen as an attack target, not from a fleet-wide
                                        search.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Targets Offered Per Effect Type:
                                        </span>{' '}
                                        In the skill editor, the{' '}
                                        <span className="text-primary">Target</span> dropdown only
                                        offers targets that make sense for the effect type you
                                        picked — a Buff cannot be aimed at enemies, and a Damage or
                                        Debuff effect is not offered your own allies. Effects that
                                        genuinely work in both directions (Charge, Control — Taunt
                                        targets your own ship — and Extend Status) keep both sets.
                                        If you already saved an effect whose target is no longer
                                        offered, it stays visible and is marked as not valid for
                                        that effect type, so nothing is silently rewritten.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Charge Manipulation:</span>{' '}
                                        Ships that add charges to their own Charged Skill each round
                                        (e.g. &quot;+1 charge if you crit&quot;) make the charged
                                        skill fire sooner. These self-gain conditions are
                                        auto-detected from skill text and tallied automatically each
                                        round from sim state (crits, enemy debuffs, active self
                                        buffs); you can also set a manual trigger count per
                                        condition. The{' '}
                                        <span className="text-primary">Ally charges / round</span>{' '}
                                        field models supporter ships that feed charges to the
                                        attacker. The{' '}
                                        <span className="text-primary">Enemy Type</span> selector
                                        enables type-conditional charge gains (e.g. gains that only
                                        trigger against a Defender). The simulation summary shows a
                                        &quot;Charged skill fires: every N rounds&quot; line
                                        reflecting the effective cadence.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Start Charged:</span> Some
                                        ships have skills that begin combat already charged. When
                                        detected from your ship&apos;s skill data, this checkbox
                                        will be pre-checked, and the damage from your charged skill
                                        is included in round 1 of the simulation.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Attacker Buffs:</span> Search
                                        and select buffs from the game&apos;s full buff list to
                                        apply to the attacking ship. Attack, Crit Rate, Crit Power,
                                        and Outgoing Direct Damage buffs feed into the existing stat
                                        multipliers. Defense Penetration buffs are added on top of
                                        the ship&apos;s own penetration stat. Buffs with no DPS
                                        effect (e.g. Speed, Hacking) are shown greyed out and have
                                        no impact on the simulation. Stackable buffs include a stack
                                        counter.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Enemy Buffs / Debuffs:</span>{' '}
                                        Select buffs or debuffs that affect the enemy — for example
                                        Defense Down (reduces enemy defense before penetration is
                                        applied) or Incoming Direct Damage Up (multiplies all direct
                                        hits the enemy receives). Out. DoT modifiers (yours) and
                                        Inc. DoT modifiers (the enemy&apos;s) are separate
                                        multipliers on corrosion and inferno damage, so +20% of each
                                        gives ×1.44. DoTs, bombs and detonations get no affinity
                                        bonus. These are debuffs your side puts on the enemy: the
                                        enemy never lands them on your ship, and they never boost
                                        its attacks or counter-attacks on you.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        Buffs and debuffs only apply during the rounds they are
                                        actually active — timed buffs expire after their duration
                                        and charged-skill buffs only appear in rounds where the
                                        charge fires. Hover a round bar on the damage chart to see
                                        which buffs and debuffs are active that round and how many
                                        turns remain.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Turn Order:</span> Each
                                        simulated round, every ship acts once in descending Speed
                                        order — higher Speed acts first. On a Speed tie the ship
                                        higher on the board acts first (top row, then middle, then
                                        bottom, and the lower column number within a row), and when
                                        two ships on opposite sides are tied in position too, your
                                        ship acts first. The enemy acts last by default (enemy
                                        default speed 50). A faster support applies its buffs before
                                        your attacker fires; a slower one starts benefiting you the
                                        following round. Set each ship&apos;s Speed in Combat
                                        Settings and on the attacker&apos;s stats panel. Debuffs
                                        that land now persist their full duration without re-rolling
                                        each round. Charged skills without direct damage (pure
                                        utility) still fire on their normal cadence and apply their
                                        effects. Speed Up buffs make a ship act earlier in the round
                                        and Speed Down buffs push it later — the turn order updates
                                        mid-round as speed changes take effect, so a buff that fires
                                        on one ship&apos;s turn is already reflected in the order
                                        for ships that have not yet acted. Ships with conditional
                                        extra actions re-enter the turn queue at their current
                                        Speed, including any live Speed buffs or debuffs.
                                        End-of-round extra actions (such as Harvester&apos;s
                                        on-ally-destroyed passive) drain after every other ship has
                                        acted, regardless of Speed. Start-of-combat, start-of-round
                                        and end-of-round effects resolve in the same turn order,
                                        across both teams. Start-of-combat effects, such as the
                                        Cloaking set&apos;s Stealth, land before any start-of-round
                                        effect.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Reactive Triggers:</span>{' '}
                                        Skill effects that react to combat events — crit-triggered
                                        debuff inflictions, charge gains on inflicting a debuff,
                                        start-of-round self-buffs, reactions when an ally lands a
                                        DoT with a critical hit (e.g. Crocus inflicting Corrosion),
                                        and reactions when an enemy uses its charged skill (e.g.
                                        Curator purging that enemy&apos;s buffs, FrontLine
                                        counter-attacking for damage and a shield once per round) —
                                        now fire from real combat events rather than being
                                        approximated as always-on conditions. The{' '}
                                        <span className="text-primary">Trigger</span> field in each
                                        ability&apos;s editor controls which event activates it.
                                        Triggers the simulator cannot derive (when attacked, ally
                                        destroyed, etc.) are treated as assume-active, preserving
                                        the existing manual-condition behavior. A reaction&apos;s
                                        own wording decides which debuffs it sees: one that says
                                        &quot;inflicts a debuff&quot; reacts only to inflicted
                                        debuffs, and one that says &quot;applying a debuff&quot;
                                        only to applied ones, such as Provoke, Concentrate Fire or
                                        the Burner set&apos;s Inferno (applied to every primary
                                        target of the attack). Every debuff an implant lands counts
                                        as applied, whatever the implant&apos;s text says.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Clause Order:</span> A
                                        skill&apos;s effects resolve in the order its text lists
                                        them. A debuff or buff written after the damage (&quot;deals
                                        300% damage. After targeting a defender, gains Crit Power Up
                                        II&quot;) lands after that hit, so it only affects later
                                        hits. Works for both teams and in the DPS calculator.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Clause Order in Battles:
                                        </span>{' '}
                                        Steals, cleanses and purges follow the same order: a buff
                                        Thresh steals before his damage boosts that hit, Sustainer
                                        cleanses his debuffs before he hits, and Sefuba&apos;s
                                        &quot;deals 160% damage and purges 1 buff&quot; hits through
                                        the buff before removing it. A Stasis Tygr inflicts before
                                        his damage counts for his own &quot;more damage to enemies
                                        with Stasis&quot; on that hit. Works for both teams.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Crit-Gated Effects:</span> In
                                        a battle, a healing simulation and the DPS calculator, an
                                        effect that says &quot;if a critical hit occurs&quot; or
                                        &quot;if this critically hits&quot; fires only when the hit
                                        really crits, and a buff it grants lands after that hit, so
                                        it only boosts later ones. On an area skill a crit against
                                        any enemy hit counts, so Lev&apos;s charged skill extends
                                        every hit enemy&apos;s debuffs and grants Crit Power Up II.
                                        Effects tied to one enemy&apos;s crit, such as
                                        Wisteria&apos;s Inferno, read that enemy&apos;s own crit.
                                        Asphodel adds one charge for each skill that crits, normal
                                        or charged, so an area hit that crits two enemies adds one.
                                        The charge comes after a charged skill resets her.
                                        &quot;When an ally critically hits&quot; (Sentinel, Hermes,
                                        Howler) also counts an ally&apos;s critting passive damage,
                                        such as Chakara&apos;s round-start hit or a counter-attack.
                                        A ship&apos;s passive crit, crit power and defence
                                        penetration bonuses also apply to its counter-attacks and
                                        its gear and implant damage procs: Lodolite&apos;s extra
                                        critical damage to defenders, and Thresh&apos;s penetration
                                        for each buff he holds when the hit lands. The Menace
                                        implant&apos;s chance to boost a critical hit applies to
                                        them too.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Stacking Reactions:</span> A
                                        passive that grants recurring stacks of a buff each time
                                        something happens, such as Nuqtu&apos;s Core Charge, adds
                                        them every time and keeps them up to the buff&apos;s cap.
                                        Nuqtu gains one stack of Core Charge I for every enemy skill
                                        action that grants a buff, however many buffs or ships it
                                        covers: an active or charged skill, one firing of a
                                        reaction, or one turn of a passive such as Ravager&apos;s
                                        Overload. Four such actions before his turn give +16%
                                        damage, and the stacks carry into later rounds until he
                                        holds 10. Works for both teams.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Debuff Extension:</span>{' '}
                                        Skills that extend debuffs or damage-over-time effects (Lev,
                                        Asphyxiator, Provider, Valerian, Wisteria) skip any enemy
                                        with affinity advantage over the caster, the same rule
                                        charge removal follows. Works for both teams.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Exposed:</span> Each stack
                                        adds 100% to the next direct hit the holder takes; a hit
                                        reads every stack and spends one. Stacks not consumed by a
                                        hit are removed at the end of the round, not at the end of
                                        the holder&apos;s turn, so Amartya&apos;s Exposed on a
                                        taunting defender amplifies the hits that follow its taunt.
                                        Works for both teams.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Taunt and Protection:</span>{' '}
                                        When several enemy ships hold Taunt, the attacker picks
                                        among them by its normal targeting order: its own row first,
                                        then the next rows, front to back. Two protectors at the
                                        same speed soak in board position order, top row first.
                                        Lionheart&apos;s start-of-round Protection refills him to 10
                                        stacks, so a stolen stack is restored the next round. Works
                                        for both teams.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Own-HP Conditions:</span> A
                                        passive that depends on the ship&apos;s own HP reads that
                                        ship&apos;s live HP wherever it is placed, on either team:
                                        Cobalt gains its charge and Out. Damage Up II only at full
                                        HP (as does his charged skill&apos;s extra damage equal to
                                        30% of his max HP), and Makoli repairs only when hit below
                                        40% HP. A reaction to a hit reads that HP once, at the hit:
                                        Makoli&apos;s 20% repair does not lift her above 40% before
                                        her Disable half is judged, so both halves fire.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Buff Steal:</span> Skills
                                        that &quot;steal a buff from the target&quot; (Pallas,
                                        Thresh, Tithonus) are now modeled as a dedicated Buff Steal
                                        ability in the editor. In a positioned battle the caster
                                        removes the newest buff from its target and takes it for
                                        itself, keeping that buff&apos;s remaining duration. On a
                                        skill that hits several enemies it steals from each enemy it
                                        hits. Protection is stealable too, but only ONE STACK at a
                                        time and only once the target has no ordinary buff left to
                                        take &mdash; the thief then genuinely protects its own
                                        allies with that stack. Tithonus&apos; charged skill also
                                        grants the stolen buff to every adjacent ally, and steals
                                        before its own purge resolves, so it takes the newest buff
                                        before the purge strips the rest. Meatshield&apos;s charged
                                        skill is a different shape: it steals Protection back until
                                        he is at 3 stacks, taking only the shortfall and leaving the
                                        rest. His skill targets himself, so it looks across the
                                        board for a holder &mdash; when several enemies hold
                                        Protection it picks the one furthest to the top and back,
                                        the same board ordering that breaks a speed tie, and the
                                        whole shortfall comes from that one ship. Works for both
                                        teams. In the single-target DPS calculator there is no
                                        target holding buffs to steal, so the ability is inert and
                                        does not change DPS.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Shields:</span> Shields build
                                        an untimed absorption pool on the holder, capped at its max
                                        HP, that soaks incoming damage before HP is touched and does
                                        not expire on its own. Ships that grant shields to allies
                                        protect every targeted ally. Shield penetration lets an
                                        attack punch through a portion of the shield: that
                                        percentage of a direct hit bypasses the pool and lands
                                        straight on HP, while the rest drains the shield first.
                                        Damage-over-time effects (Inferno and Corrosion) bypass
                                        shields entirely and always hit HP, and bombs drain the
                                        shield in full. A live shield also powers shield-conditional
                                        effects such as the Arcane Siege implant. The per-round ship
                                        overview shows each ship&apos;s shield granted, absorbed,
                                        and current shield pool for the round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Enemy Adjacency:</span> Some
                                        skills splash their effect onto enemies adjacent to the
                                        target on the board, either including the targeted enemy
                                        (e.g. Asphyxiator&apos;s active Inferno) or hitting only its
                                        neighbours (e.g. Vindicator&apos;s Provoke and Out. Damage
                                        Down, Meiying&apos;s Stasis). Demolisher&apos;s passive also
                                        detonates a splash equal to 100% of the exploded Bomb&apos;s
                                        damage onto the bombed enemy&apos;s neighbours, ignoring
                                        Defense and unable to critically hit. A Bomb&apos;s
                                        detonation and this splash resolve before any other reaction
                                        to the hit that set it off, on either side: the splash lands
                                        before the struck ship&apos;s own &ldquo;when directly
                                        damaged&rdquo; reaction or an ally&apos;s on-crit follow-up.
                                        A Bomb that explodes at its holder&apos;s turn start, and
                                        the reactions to it, resolve before the holder acts:
                                        Demolisher takes 2 charges from Akula first, so Akula uses
                                        her normal skill instead of a charged skill that was ready.
                                        This resolves on the positioned board; in the single-target
                                        DPS calculator there are no neighbours, so it has no effect.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Per-enemy conditions:</span>{' '}
                                        When a skill&apos;s debuff reaches several enemies, a
                                        condition about the enemy (its debuffs, HP, stats, whether
                                        it was repaired this round, or its role) is checked against
                                        each enemy separately. A role condition such as
                                        Gallant&apos;s &ldquo;if the target is a defender&rdquo;
                                        reads the enemy ship&apos;s own role; the Enemy Type
                                        selector only answers in the DPS calculator, where the enemy
                                        has no ship. Role damage bonuses work the same way: an area
                                        hit from Gallant, IonScorp, Meiying, Zeolite or Lodolite
                                        deals its bonus only to the struck enemies of the named
                                        role, and Zeolite&apos;s passive purges a buff from each
                                        struck defender. Amartya&apos;s Defense Shred and Exposed
                                        land only on a repaired or Taunt-gaining enemy that is
                                        itself a defender. A bonus that counts something on the
                                        enemy (its debuffs, buffs or neighbours, as with Ravager,
                                        Lev or Panguan) or checks its status (Wrecker&apos;s
                                        Inferno) is worked out for each struck enemy from what it
                                        carried before the hit. A passive that reacts to the
                                        ship&apos;s own hits (Bayah&apos;s and Bizon&apos;s debuffs)
                                        is checked the same way. A bonus the ship gains for itself
                                        when &ldquo;the target&rdquo; qualifies (Malvex&apos;s
                                        shield, Zosimos&apos;s and Nuqtu&apos;s charges,
                                        Anemone&apos;s Taunt, Tygr&apos;s extra action for hitting
                                        an enemy in Stasis) is gained once if any struck enemy
                                        qualifies, and so is a passive gain for hitting a debuffer
                                        or supporter (Anjian, Rys, Sha Xing, Shashou), judged by
                                        each struck enemy&apos;s own role (in the DPS calculator,
                                        the Enemy Type selection: Debuffer or Supporter matches, Any
                                        / Unknown does not). Selenite&apos;s charge for &ldquo;any
                                        target&rdquo; with Stealth counts only the enemies her skill
                                        hits, and Chakara&apos;s charge for &ldquo;all damaged
                                        enemies&rdquo; being faster needs every enemy her skill hits
                                        to be faster.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">On-kill passives:</span> A
                                        passive worded &ldquo;upon destroying an enemy&rdquo; or
                                        &ldquo;when this Unit destroys an enemy&rdquo; (Meiying,
                                        Gallant, Valiant) needs the ship&apos;s own kill: a direct
                                        hit or its own Bomb, not a teammate&apos;s hit or a
                                        damage-over-time tick. One worded &ldquo;when an enemy is
                                        destroyed&rdquo; (Liberator, Sokol) reacts to any enemy
                                        death. Liberator&apos;s all-allies +1 charge comes once per
                                        action that kills, however many enemies that action
                                        destroys. Paracelsus&apos;s &ldquo;upon being destroyed by
                                        direct damage&rdquo; needs a direct hit for both its damage
                                        and its Everliving Regeneration II.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Buff counts:</span> Every
                                        stack of a buff counts as one buff. Butcher&apos;s
                                        &ldquo;35% for each buff on the enemy&rdquo; counts a
                                        Centurion holding 4 stacks of Core Charge I as 4 buffs; the
                                        same goes for Nuqtu&apos;s &ldquo;3 or more buffs&rdquo;,
                                        Rhodium, Valiant, Sustainer and Thresh, and for &ldquo;the
                                        enemy with the most buffs&rdquo;. A purge still removes the
                                        newest whole buff, all its stacks at once. Works for both
                                        teams.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Debuff counts:</span> A
                                        condition that counts debuffs, on an enemy or on the ship
                                        itself (Sustainer&apos;s &ldquo;if this Unit has no
                                        debuffs&rdquo;, Meatshield&apos;s repair for each debuff on
                                        itself), counts every damage-over-time stack as a debuff:
                                        one &ldquo;2 stacks of Corrosion&rdquo; application is two
                                        debuffs. A count of damage-over-time effects (Anemone,
                                        Snakeroot) counts each stack too, but never a Bomb, which is
                                        a debuff and not a damage-over-time effect. Snakeroot&apos;s
                                        passive is its own 120% hit on an enemy for every 4th
                                        damage-over-time stack inflicted on that enemy during the
                                        fight, from any ship. Stacks that expire or are cleansed
                                        still count, and resisted stacks do not. Each stack also
                                        rolls its own landing: Snakeroot&apos;s 2 stacks can land 0,
                                        1 or 2, and every stack that fails is its own resist. The
                                        same goes for Amartya&apos;s 2 stacks of Defense Shred or
                                        Exposed, and each of her stacks that lands counts as its own
                                        infliction. A reaction to a debuff being inflicted
                                        (Oleander&apos;s charge, Provider&apos;s hit, Lingshe&apos;s
                                        Stealth, Hayyan&apos;s repair, the Firewall implant&apos;s
                                        chance) fires once per stack that lands, within its own
                                        once-per-cast or once-per-round limits. Firewall&apos;s
                                        Block Debuff works the moment it procs: if Curator&apos;s
                                        Attack Down III procs it, the same skill&apos;s Crit Power
                                        Down III is blocked and rolls nothing. The same goes for
                                        damage-over-time stacks: a proc on Snakeroot&apos;s first
                                        Corrosion I stack blocks her second. APEX&apos;s 3% shield
                                        fires at most once per skill cast, whoever cast it: her
                                        active landing two debuffs, plus the debuffs Provider
                                        answers them with, gives one shield; an enemy&apos;s attack
                                        that wakes Warden&apos;s debuffs gives one more. Her Block
                                        Shield, and Xcellence&apos;s strike when an enemy resists a
                                        debuff, fire at most once per enemy per skill cast: Curator
                                        hitting three enemies who each resist both its debuffs gives
                                        one Xcellence strike on each. Reactions to a critical DoT
                                        (Crocus, Wisteria) still fire once per application;
                                        Wisteria&apos;s answers a critical Corrosion only.
                                        Belladonna rolls her conversion once per new Corrosion stack
                                        and converts only that stack: Corrosion the enemy already
                                        holds is never converted by a later infliction.
                                        Hemlock&apos;s Toxic Overflow spread inflicts its Corrosion
                                        I as Hemlock: each neighbour rolls its own resist, every
                                        reaction to an inflicted debuff or Corrosion hears a landed
                                        one, and her repair counts only the enemies it landed on.
                                        The spreads that land at one round&apos;s end count as one
                                        event: Hemlock and Oleander gain one charge for them
                                        together, however many enemies spread or neighbours they
                                        reach. Anemone&apos;s repair when an enemy takes
                                        damage-over-time damage fires once per stack that ticks: 3
                                        Corrosion stacks and 1 Inferno give four repairs. A cleanse
                                        removes stacks the same way: &ldquo;cleanses 1 debuff&rdquo;
                                        on 2 Corrosion stacks leaves 1. The most recently inflicted
                                        debuff goes first, named debuff or damage-over-time stack
                                        alike (stacks inflicted together share one time); Acidic
                                        Decay cannot be cleansed. Acidic Decay is a kind of
                                        Corrosion: a Corrosion detonation, Toxic Overflow, a
                                        &ldquo;has Corrosion&rdquo; check, a skill that names
                                        Corrosion and a reaction to inflicting Corrosion all count
                                        it. Likewise a skill that names Inferno also reaches White
                                        Phosphorus. Defense Shred is cleansed one stack at a time: 3
                                        stacks, &ldquo;cleanses 1 debuff&rdquo;, 2 stacks left. Each
                                        stack of a debuff that stacks rather than refreshing counts
                                        as one debuff: 3 Defense Shred stacks meet Crocus&apos;s
                                        &ldquo;3 or more debuffs&rdquo;, and so do Amartya&apos;s 2
                                        Exposed stacks plus Crocus&apos;s own Corrosion. Cheat Death
                                        wipes Defense Shred like any other debuff. Every DoT stack,
                                        Bomb and Echoing Burst is a debuff too: debuff extensions
                                        such as Lev&apos;s, cleanses, duration cuts, debuff counts
                                        and Cheat Death all treat them that way, except that
                                        Nyxen&apos;s damage-over-time cleanse skips them. A Bomb or
                                        Echoing Burst is not a damage-over-time effect, so
                                        Provider&apos;s extension of damage-over-time debuffs leaves
                                        them alone and Crocus never answers an ally&apos;s critical
                                        Bomb; an Echoing Burst is a Bomb-type debuff. A Bomb or
                                        Echoing Burst removed by a cleanse or Cheat Death never
                                        detonates, but one whose duration a cut drives to 0
                                        detonates at once. Nyxen&apos;s Bomb cleanse takes Bombs and
                                        Echoing Burst; her damage-over-time cleanse takes only
                                        Corrosion, Inferno and other DoTs, never a Bomb or Echoing
                                        Burst; both take the newest first. Heliodor&apos;s and
                                        Pestilence&apos;s cut to the duration of all debuffs
                                        shortens every DoT, Bomb and Echoing Burst too; a DoT cut to
                                        0 turns ends without ticking again, and an Echoing Burst cut
                                        to 0 bursts everything it has gathered up to the cut. An
                                        Echoing Burst gathers only the direct damage dealt to the
                                        ship it is on, from the moment it is applied until it
                                        bursts; damage to other enemies never counts.
                                        Valkyrie&apos;s own hit that applies it lands first and is
                                        not gathered, and neither is Demolisher&apos;s Bomb splash.
                                        A counter-attack&apos;s hit on its ship is gathered; a hit
                                        Protection redirects counts for neither the ship nor its
                                        protector. Bombs and Echoing Bursts that go off together,
                                        from one cut or expiring on the same turn, detonate in the
                                        order they were applied; if the first triggers Cheat Death,
                                        the rest are wiped and never detonate. If the first destroys
                                        the ship instead, the rest still detonate, and every Bomb on
                                        a destroyed ship splashes its neighbours once, including
                                        Bombs a skill detonated in the lethal blow. Each DoT and
                                        Bomb keeps its applier&apos;s attack from when it was
                                        inflicted, for its whole duration and whoever detonates it.
                                        A Bomb also keeps its applier&apos;s detonation bonuses, and
                                        a DoT&apos;s ticks keep its applier&apos;s damage-over-time
                                        bonuses. A ship detonating DoTs it inflicted itself uses
                                        those same bonuses; DoTs another ship inflicted detonate at
                                        the detonating ship&apos;s. A timed Inc. DoT Damage Up on
                                        the victim counts from the next tick; one from an aura or a
                                        skill&apos;s standing effect counts from the applier&apos;s
                                        next turn. A detonation is cut by the victim&apos;s own
                                        damage-over-time reductions (Voron, Vortex Veil) and raised
                                        by Wildfire&apos;s Scorching Radiation bonus exactly as a
                                        tick is, and Inc. DoT Damage Up increases the damage dealt
                                        by each tick of a hit converted into a damage-over-time
                                        effect. Cheat Death never expires on a timer: it stays until
                                        a lethal hit uses it. Reactions to an enemy cleansing a
                                        debuff (Pestilence, Larkspur, Grif, Arum, Yarrow) also hear
                                        the cleanses an enemy&apos;s passive performs (Nuqtu,
                                        Purifier, AEGIS, Hermes, Howler), but not a duration cut; a
                                        cleanse that such a reaction provoked triggers them again.
                                        Pestilence&apos;s Corrosion lands on the enemy that
                                        cleansed. A count written after an infliction in the same
                                        skill includes what that skill landed, enemy by enemy:
                                        Crocus&apos;s Corrosion II counts toward her own &ldquo;3 or
                                        more debuffs&rdquo; Stasis (Asphyxiator&apos;s and
                                        Anemone&apos;s gates likewise), and a resisted one does not.
                                        A passive reacting to the hit (Bayah) counts only the
                                        debuffs from before the skill. APEX&apos;s passive shield
                                        arrives as the skill&apos;s first debuff lands, so her
                                        charged skill&apos;s &ldquo;If this Unit has an active
                                        shield&rdquo; Disable lands once an earlier debuff in it has
                                        landed. Likewise Belladonna&apos;s charged Corrosion II, if
                                        her passive converts it to Acidic Decay as it lands, counts
                                        toward that skill&apos;s &ldquo;3 or more Acidic
                                        Decay&rdquo; Stasis.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Team Ships:</span> Pick a
                                        ship into any of the four team slots and its real skills are
                                        parsed and simulated — the same full ability editor as the
                                        attacker opens on each team card, with combat stats (attack,
                                        crit rate, crit damage, defense penetration, hacking,
                                        defense, HP) and an affinity selector auto-filled from the
                                        ship&apos;s data and fully editable. Team ships deal real
                                        damage, and the round chart reports it as{' '}
                                        <span className="text-primary">Team round total</span> — the
                                        whole side&apos;s output for that round, this ship plus
                                        every ally, with the allies&apos; own share broken out
                                        beside it. The side total is the number to compare when you
                                        swap the attacker: a different attacker buffs its allies
                                        differently and feeds their reactions differently, so it
                                        changes what the rest of the team puts out, and neither
                                        figure alone shows that. Team damage reduces the
                                        enemy&apos;s HP (so HP-threshold gates fire at the right
                                        round) and is never added to the attacker&apos;s own DPS
                                        totals, so the per-config DPS comparison stays a clean
                                        measure of the attacker. Team ships apply their own DoTs and
                                        debuffs on their actual turns using their own stats and
                                        affinity, fire their own reactive triggers (crit-triggered
                                        effects, charge-on-inflict, start-of-round buffs), and grant
                                        ally-wide buffs and charge gains to the whole team —
                                        including the attacker. The buff and debuff pickers on team
                                        cards are manual extras only, for effects not covered by the
                                        ship&apos;s parsed skills. Exposed, Toxic Overflow, and Hit
                                        Mitigation can&apos;t be applied this way — they are
                                        one-shot statuses consumed by a single hit or round, and a
                                        hand-picked status carries no turn count for that to spend,
                                        so picking one manually has no effect; they apply in full
                                        only when a ship&apos;s own skill grants them. On the round
                                        chart, the attacker keeps its solid cumulative line and a
                                        dashed &quot;with team&quot; line shows the side&apos;s
                                        running total; because the enemy dies on that total, the
                                        kill mark sits on the dashed line at the round it empties
                                        the HP pool.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Area skills:</span> A skill
                                        whose pattern hits several enemies lands its debuffs on
                                        every enemy it hits &mdash; Stasis, Provoke, Disable and
                                        Concentrate Fire included &mdash; and its shield removal
                                        strips each of them, even where the text says &ldquo;the
                                        primary target&rdquo;. Each enemy rolls its own resist,
                                        including against Lingshe&apos;s Bomb countdown cut.
                                        Reactions follow suit: Defiant gains a shield and Warden
                                        lands its extra debuff once per enemy, and Laika gains a
                                        shield per enemy stripped; Hemlock gains one charge per
                                        skill cast however many enemies it debuffs. A Stasis the
                                        skill lands is not shortened by that same hit. Damage over
                                        time (Corrosion, Inferno) and Bombs spread the same way:
                                        every enemy hit gets its own stacks, none of them scaled by
                                        affinity. Crits are per enemy too: Wisteria&apos;s crit
                                        Inferno and Valerian&apos;s crit extension land only on the
                                        enemies the hit critted, and Crucialis&apos;s extra damage
                                        on a critical hit is added only to the enemies she critted.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Stasis:</span> Every direct
                                        hit on a ship in Stasis takes one turn off it as it lands,
                                        whoever lands it. Two hits before its turn free a ship from
                                        a 2-turn Stasis, and it acts that same round. Damage over
                                        time and Bombs do not shorten Stasis, and neither do ships
                                        whose attacks &ldquo;do not reduce Stasis&rdquo;, such as
                                        Akula. A stasised ship does not react to a hit that lands
                                        while it is in Stasis, even the hit that frees it, but does
                                        react to a later hit once the Stasis is gone, even a
                                        follow-up hit within the same exchange. A skill that deals
                                        damage and then inflicts Stasis (Razi&apos;s charged) draws
                                        no reaction to its own hit, because the Stasis is on by the
                                        time the reaction would resolve.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Statuses landed by a reaction:
                                        </span>{' '}
                                        A buff or debuff that lands on a ship during its own turn
                                        does not tick down at the end of that turn. Iridium&apos;s
                                        1-turn Speed Down on the ship that just hit him still slows
                                        its next turn, Guardian&apos;s Provoke drags the critting
                                        enemy&apos;s next attack onto him, and Flamel&apos;s 2-turn
                                        Stasis costs its attacker the next two turns unless a hit
                                        shortens it. A Stasis works the moment it lands: the ship
                                        takes no further reactions that turn.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Passive damage is direct damage:
                                        </span>{' '}
                                        A hit from a passive (Chakara&apos;s round-start hit, Grif,
                                        Provider, Sentinel and the like) and a counter-attack are
                                        direct hits like any skill hit. They wake &ldquo;when
                                        directly damaged&rdquo; passives, shorten Stasis, are
                                        redirected by Protection, use the attacker&apos;s shield
                                        penetration and spend Exposed. They also feed damage-taken
                                        shields: Malvex shields off a counter-attack or round-start
                                        hit aimed at him, and Quixilver off any hit that breaks
                                        through her shield. A counter-attack sets off another
                                        counter-attack only when that one is a &ldquo;primary
                                        target&rdquo; counter like Stalwart&apos;s. Damage over time
                                        and Bomb explosions are not direct hits.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">How reflect is sized:</span>{' '}
                                        A reflect returns a share of the hit the attacker threw
                                        (their attack times the skill&apos;s percentage), boosted by
                                        the reflecting ship&apos;s own Outgoing Damage Up, then
                                        reduced by the attacker&apos;s Defense and damage
                                        reductions. The attacker&apos;s attack as its buffs and
                                        debuffs leave it counts (Attack Up II raises the reflect by
                                        30%), and so does the affinity matchup between the two
                                        ships, Affinity Overrides included as on a counter-attack:
                                        the reflecting ship&apos;s Offensive Override and the
                                        attacker&apos;s Defensive Override both apply. Critical hits
                                        and the attacker&apos;s own Outgoing Damage Up do not change
                                        it. A shield that absorbs the hit does not stop the reflect,
                                        but a hit that is blocked or nullified by a Barrier reflects
                                        nothing.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Reflects and Protection:
                                        </span>{' '}
                                        Nosorog&apos;s reflect is direct damage to the attacker and
                                        lands like a counter-attack: Warden hitting Nosorog takes
                                        the reflect, then inflicts Corrosion on him and repairs, and
                                        every counter-attacker (Stalwart, Centurion, Nyxen) answers
                                        it. Like any direct hit, the reflect is redirected by the
                                        attacker&apos;s protector&apos;s Protection, uses
                                        Nosorog&apos;s shield penetration, and is boosted by and
                                        spends the attacker&apos;s Exposed, and spends a Titanite
                                        Plating stack. A stealthed attacker takes it reduced by its
                                        stealth-conditional damage reductions (Voidshade, Wusheng),
                                        as it does a counter-attack. It is damage Nosorog dealt, so
                                        his own damage-dealt leech (the Leech set) repairs off it,
                                        as it does off a counter-attack. The Reflect gear set&apos;s
                                        bounce also fires on splash hits, not only on a hit aimed at
                                        the wearer. In every other respect it works the same way:
                                        the same reactions answer it (Warden, Isha, every
                                        counter-attacker), the attacker&apos;s Inc. Damage Up and
                                        Down, Defense Down and Exposed change it, Protection
                                        redirects it, it uses the wearer&apos;s defence penetration
                                        and shield penetration against the attacker&apos;s Defense,
                                        it spends Exposed and Titanite Plating, and the
                                        wearer&apos;s Leech set repairs off it. A ship with both
                                        reflects a hit aimed at it twice, one bounce per source; a
                                        splash hit bounces only the set&apos;s reflect. A hit that
                                        Protection moves entirely onto the protector
                                        (Lionheart&apos;s 10 stacks) is not direct damage to the
                                        ship it was aimed at: that ship does not counter or react,
                                        and its Stasis does not drop, but the skill&apos;s debuffs
                                        and other effects still land on it. When only part of the
                                        hit is moved (Meatshield&apos;s 30%), the share it keeps is
                                        still direct damage.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            &ldquo;As a primary target&rdquo; reactions:
                                        </span>{' '}
                                        A &ldquo;when directly damaged as a primary target&rdquo;
                                        passive (Stalwart, Nosorog, Malvex) fires at most once per
                                        incoming attack, counting every reaction that attack sets
                                        off. The first aimed hit uses it up &mdash; the attack
                                        itself, a counter-attack, or a passive hit such as
                                        Sentinel&apos;s or Provider&apos;s. An area attack&apos;s
                                        hit on a ship it was not aimed at does not count, but an
                                        attack that hits the whole enemy side (Curator&apos;s
                                        active) has every enemy it strikes as a primary target, so
                                        each of them reacts once. Each attack of a multi-attack
                                        skill (Enforcer) brings its own, and each hit&apos;s primary
                                        target is the enemy it is actually aimed at, even after a
                                        kill re-aims it. Ripper crits Stalwart, Stalwart counters
                                        Ripper, and Sentinel&apos;s follow-up hit draws no second
                                        counter. Plain &ldquo;when directly damaged&rdquo; passives
                                        (Isha, Opal) fire on every hit.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Chained reactions:</span> A
                                        reaction can set off further reactions, on either team, but
                                        a passive never reacts to something its own earlier reaction
                                        set off. Hit an enemy Purifier and his passive cleanses 2
                                        debuffs; that wakes Grif, whose hit does not make
                                        Purifier&apos;s passive cleanse again. On Purifier&apos;s
                                        own turn his skill cleanses, Grif hits him, and his passive
                                        does cleanse, because that chain started with his skill. A
                                        passive still reacts once to each separate event: Provider
                                        hits twice when APEX lands two debuffs. Reactions to the
                                        same event resolve in turn order across both teams, fastest
                                        ship first, and a reaction set off by another reaction
                                        resolves after it, within the same turn.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Dying ships:</span> Every
                                        reaction triggers before a ship dies. A ship destroyed by a
                                        hit still fires its own reactions to that hit: Warden still
                                        inflicts Corrosion I on the attacker, Stalwart still
                                        counters, Heliodor still repairs her allies. A repair cannot
                                        bring the destroyed ship itself back. A debuff the killing
                                        hit lands on the dying ship still lands (Enforcer&apos;s
                                        crit Defense Shred), but no other ship reacts to it:
                                        Provider stays silent until the next hit strikes a living
                                        enemy.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Purges:</span> A purge on a
                                        skill that hits several enemies strips buffs from every
                                        enemy it hits, not just the main target. Tithonus gains
                                        another action each time one of his skills purges four or
                                        more buffs in total, so he can chain them; the simulator
                                        stops a chain after 20 extra actions in one round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Charge removal:</span> A
                                        skill that removes charges from the enemy&apos;s charged
                                        skill (Opal, Provider, Sefuba) drains every enemy it hits
                                        and no one outside its pattern. Zosimos&apos;s passive
                                        drains only the enemy that performed the repair, and
                                        Demolisher&apos;s only the enemy its Bomb exploded on.
                                    </p>
                                    <p className="text-theme-text">
                                        <span className="text-primary">
                                            Multi-Hit Crits and Extra Actions:
                                        </span>{' '}
                                        Multi-hit skills (e.g. &quot;attacks three times&quot;)
                                        crit-check each hit individually — on-crit follow-up effects
                                        (such as crit-triggered debuffs) fire once per critting hit.
                                        Every reaction to one hit resolves before the next hit
                                        lands: Enforcer&apos;s crit Defense Shred from his first hit
                                        is already on the target for his second, and Stalwart&apos;s
                                        counter to the first hit lands before the second. If a
                                        counter destroys the attacker, its remaining hits never
                                        happen. Each hit also counts as its own action for every
                                        &ldquo;once per skill&rdquo; limit: each of Enforcer&apos;s
                                        critting hits lands a Shred, and Provider, APEX, Hayyan,
                                        Oleander, Xcellence and Insidiousness answer every one.
                                        Ships with &quot;extra action&quot; passives (Nuqtu,
                                        Sustainer, Liberator, Tygr, Tormenter) take a full
                                        additional turn each round, re-entering the turn queue at
                                        their Speed position. An extra action is a turn, so a stack
                                        gained &quot;every turn&quot; (Sokol&apos;s and Lev&apos;s
                                        Blast, Butcher&apos;s Overload, Nemesis&apos;s Warding
                                        Screen) is gained again on it. When an extra turn occurs,
                                        the round tooltip shows a{' '}
                                        <span className="font-semibold">+N extra turn</span> line
                                        beneath the charge counter.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Defense Calculator
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Runs the real combat engine over each ship&apos;s own parsed
                                        skills, rather than the older static formula alone. Each
                                        card stacks three figures &mdash; rounds survived, damage
                                        absorbed, and the old static estimate (now Theoretical EHP)
                                        &mdash; so you can see where the measurement and the
                                        estimate agree and where they don&apos;t.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Enemy Team, Team &amp; Rounds:
                                        </span>{' '}
                                        The page has three separate collapsible cards.{' '}
                                        <span className="font-semibold">Enemy Team</span> is where
                                        you build the group bombarding the ship &mdash; real ships
                                        (their parsed skills fire for real) or quick manual
                                        attack/defense lines.{' '}
                                        <span className="font-semibold">Team</span> is its own card,
                                        for healers and protectors on the ship&apos;s own side.{' '}
                                        <span className="font-semibold">Combat Settings</span> holds
                                        only the length of the fight (1&ndash;50 rounds) and the
                                        buffs shared by every configuration. All three apply to
                                        every ship you are comparing, so swapping in a different
                                        build tests it against the exact same pressure.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Rounds survived</span> is the
                                        first headline number: how long the ship lasted, and whether
                                        it was destroyed or was still standing when the window ran
                                        out.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Damage absorbed:</span>{' '}
                                        everything thrown at the ship across the window, summed
                                        across every channel &mdash; direct hits, damage over time,
                                        bombs, detonations and reflected damage &mdash; measured
                                        BEFORE the ship reduced any of it. Every reduction the ship
                                        itself applies is deliberately left out: Defense mitigation,
                                        its own Inc. Damage Down, squad-leader incoming protections,
                                        gear-sourced damage reduction, the Vortex Veil
                                        damage-over-time reduction, block procs, and the reduction
                                        the ship applies to reflected damage coming back at it.
                                        Shields and Barrier still count, because those pools eat
                                        damage that arrived rather than reducing what was thrown
                                        &mdash; and so does Shield Converter, which turns a hit into
                                        shield rather than shrinking it. So a defensive ability on
                                        the ship itself never lowers this number{' '}
                                        <em>through its own damage reduction</em>, and it raises the
                                        number whenever it buys the ship another round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Two things that ability will not do, though:
                                        </span>{' '}
                                        it will not raise the figure if the ship already survived
                                        the whole window (nothing was killing it either way), nor if
                                        the ship still dies to the very same incoming hit as before.
                                        The figure grows one whole hit at a time &mdash; see below
                                        for why that is not the same as one whole round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Debuffing the attacker DOES lower it:
                                        </span>{' '}
                                        an <span className="font-semibold">Attack Down</span> or{' '}
                                        <span className="font-semibold">Out. Damage Down</span> your
                                        ship puts on the enemy shooting at it now shrinks what that
                                        enemy throws, so less is thrown and the figure falls.
                                        Measured on a four-round window against one 10,000-attack
                                        enemy: 40,000 absorbed with no debuff, 30,000 with your
                                        Attack Down at &minus;25%, 20,000 at &minus;50%, and 4,000
                                        at &minus;90%. Out. Damage Down behaves the same way, and an
                                        Out. Damage UP on the enemy pushes the figure the other way,
                                        to 60,000. This is a change: for one release the engine
                                        honoured only the attacker&apos;s OWN outgoing modifiers and
                                        silently ignored yours, so every ship that lands one of
                                        these on its attacker read as less durable than it actually
                                        plays. Seventeen ships inflict an Attack Down or an Out.
                                        Damage Down somewhere in their kit, and five of them do it
                                        from a passive rather than from a skill you fire &mdash;
                                        Arum, Bayah, Opal, Shepherd and Warden. Only the
                                        refit-active passive applies, so Opal, Shepherd and Arum
                                        inflict theirs on either of their first two passives, while
                                        Bayah&apos;s and Warden&apos;s need the second passive
                                        active.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            One limit worth knowing:
                                        </span>{' '}
                                        this reaches the ordinary attacks an enemy makes on its
                                        turn, which is the overwhelming majority of what it throws.
                                        It does <span className="font-semibold">not</span> yet reach{' '}
                                        <span className="font-semibold">counter-attacks</span> or{' '}
                                        <span className="font-semibold">reactive procs</span>{' '}
                                        &mdash; those take a different route through the engine and
                                        still ignore a suppressed attacker. So a debuffed enemy that
                                        counters, or that fires a &ldquo;when this happens&rdquo;
                                        passive, hits at full strength for now. Other kinds of buff
                                        and debuff you apply to an enemy are also still added rather
                                        than tier-shadowed across the two sides. Both are tracked as
                                        follow-up work.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Two of the same debuff do not add up.
                                        </span>{' '}
                                        If the enemy is already under an Attack Down and you land
                                        another, the STRONGER one applies on its own &mdash; it does
                                        not stack with the weaker. An enemy carrying a &minus;15%
                                        Attack Down I that you hit with a &minus;45% Attack Down III
                                        throws at &minus;45%, not &minus;60%, and that holds
                                        whichever side applied the stronger one &mdash; if the
                                        enemy&apos;s own is the stronger, yours is the one that is
                                        shadowed. This is the general rule for buffs and debuffs,
                                        not something specific to this page: only damage over time
                                        and bombs stack, plus each Repair Over Time and Power
                                        Infused Nanobots grant, which is kept as its own copy. Two
                                        DIFFERENT debuffs still combine: an Attack Down and an Out.
                                        Damage Down on the same enemy both apply.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        There is also an exception on the ALLY side rather than the
                                        ship&apos;s own: damage an ally soaks through{' '}
                                        <span className="font-semibold">Protection</span> is counted
                                        against that ALLY, not against this ship, so adding a
                                        protector lowers the figure shown here (a 30% redirect over
                                        the same four rounds takes 40,000 down to 28,000). The slice
                                        is not lost &mdash; it is simply booked on the ship that
                                        actually ate it, which is only visible on that ship&apos;s
                                        own card.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            The figure moves in whole HITS, not whole rounds.
                                        </span>{' '}
                                        It only grows when the ship survives one more incoming hit,
                                        never by the sliver a reduction shaves off each one.{' '}
                                        <span className="font-semibold">
                                            Against a single attacker that is the same thing as a
                                            round
                                        </span>{' '}
                                        &mdash; the round is one hit &mdash; so two such ships that
                                        die on the same round do show the same figure even if one is
                                        tankier.{' '}
                                        <span className="font-semibold">
                                            Against several attackers it is finer than a round.
                                        </span>{' '}
                                        A round is several hits, and a reduction can carry the ship
                                        past the first attacker&apos;s hit so that it also eats the
                                        second before dying; the fight ends with the turn that
                                        destroys the ship, so the frailer one never sees that second
                                        hit at all. Measured on a 100,000 HP ship at 5,000 Defense
                                        under two 40,000-attack enemies: it dies on round 4 having
                                        absorbed 280,000, and with Defense Up II it still dies on
                                        round 4 but absorbs 320,000 &mdash; one extra hit, same
                                        round of death. Deliver that identical pressure with one
                                        80,000-attack enemy instead and both read 320,000. That is
                                        why rounds survived sits above it: the two together tell you
                                        whether a change bought a whole round or just one more hit.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            On a ship that SURVIVES, this number describes the
                                            attackers, not the ship.
                                        </span>{' '}
                                        Nothing killed it, so the figure is simply everything the
                                        enemy team managed to throw in the window &mdash; and two
                                        survivors that both last the FULL window under the same
                                        enemies report the same total however differently tanky they
                                        are, <em>provided neither of them kills an attacker</em>.
                                        Read as a comparison, that tie means nothing. Its own
                                        OFFENCE is the one thing that does separate two survivors,
                                        and it separates them DOWNWARDS &mdash; the harder-hitting
                                        ship is thrown less. That happens two ways. It can end the
                                        fight: wipe the enemy team on round 6 of a 20-round window
                                        and the run stops there, so 14 rounds of fire are never
                                        thrown. Or it can just thin the volley while still standing
                                        for the whole window: measured against two 5,000-attack
                                        enemies over six rounds, a ship with no attack absorbed
                                        60,000, one that killed a single attacker part-way through
                                        absorbed 40,000, and one that killed it sooner absorbed
                                        30,000 &mdash; all three survived all six rounds. The fix
                                        either way is to raise enemy attack, add attackers, or
                                        extend the rounds until the ships actually die; only then
                                        does the figure measure the ship. For a survivor it is a
                                        lower bound on durability, never a limit.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Theoretical EHP</span> is the
                                        third figure, and the old static one: an estimate computed
                                        from configured stats, not a live measurement. Different
                                        buffs add together, while the same buff from several sources
                                        counts once at its highest tier, and reduction from anything
                                        other than defence is capped at 70% in total. No enemy ever
                                        fires at it round by round, and it cannot see shields,
                                        Barrier or self-repair. A kit buff whose own grant carries a
                                        condition is held back UNLESS this figure can tell, from
                                        what you have configured on this page, that the condition is
                                        actually satisfied. HP-based gates are checked against a
                                        ship at full health: Redeemer&apos;s first passive grants
                                        Defense Up II only once its own HP drops below 60%, so at
                                        full health this figure leaves that +30% Defense out &mdash;
                                        on a 100,000 HP ship at 5,000 Defense that is the difference
                                        between counting it (283,125) and holding it back (240,062).
                                        Roster-based gates are checked against the ally and enemy
                                        rosters on this page: Chakara&apos;s &ldquo;lowest Speed
                                        among allies&rdquo; counts as soon as no ally in your team
                                        roster is as slow or slower (an empty team roster counts too
                                        &mdash; Chakara is trivially the slowest ship on a team of
                                        one), and Asphyxiator/Bayah&apos;s &ldquo;enemy has N+
                                        debuffs&rdquo; counts once your team roster is configured to
                                        land at least that many distinct debuffs on a configured
                                        enemy. Every gate is resolved ONCE against that configured
                                        state, not re-evaluated turn by turn &mdash; this is not a
                                        second combat simulation. A gate this figure genuinely
                                        cannot answer (Taunt/Provoke status, a live crit, an enemy
                                        type, and similar) still gets held back, exactly as before.
                                        When a config has one or more buffs held back this way, the
                                        card lists them under &ldquo;Not counted
                                        (conditional)&rdquo; by name and reason, e.g. &ldquo;Defense
                                        Up II - below 60% HP&rdquo;. A buff you add yourself through
                                        the buff picker is unaffected by any of this &mdash; it
                                        always counts, gate or no gate. Because roster-based gates
                                        now read your team and enemy setup, Theoretical EHP is no
                                        longer a pure hangar-stats number &mdash; changing the team
                                        roster or the enemy debuffs you have configured can move it
                                        even though nothing about the measured ship itself changed.
                                        Theoretical EHP is shown so you can compare, but where the
                                        two disagree the measured pair is the one that saw the real
                                        fight.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">The breakdown</span> (to
                                        hull, absorbed by shield, blocked by Barrier, converted to
                                        shield) sits below the two measured figures &mdash; after
                                        the &ldquo;Compared to best&rdquo; row and the survivor note
                                        where those are shown &mdash; and above Theoretical EHP. It
                                        describes what actually reached the ship <em>after</em>{' '}
                                        everything it does to shrink an incoming hit &mdash;
                                        Defense, its own Inc. Damage Down, gear reduction and block
                                        procs, not Defense alone. It is labelled with its own
                                        sub-total. Those rows are on a different axis from the
                                        headline and are not meant to add up to it.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Editing a ship&apos;s skills:
                                        </span>{' '}
                                        each ship card has a <em>Show Advanced</em> section holding
                                        the same skill editor the DPS and Healing calculators use,
                                        so you can read the parsed abilities behind a ship&apos;s
                                        active, charged and passive skills and add or change them by
                                        hand. The Passive row appears whenever the ship <em>has</em>{' '}
                                        passive skill text, even when the parser read no abilities
                                        out of it &mdash; purely defensive and repair passives often
                                        parse to nothing, and those are exactly the ones worth
                                        entering manually on this page.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Charge Count</span> and{' '}
                                        <span className="text-primary">Start Charged</span> also
                                        live in Show Advanced. Some ships have skills that begin
                                        combat already charged (Akula, Chimei, Los, Sansi, Valkyrie
                                        and Wusheng); when detected from the picked ship&apos;s
                                        skill data, Start Charged is pre-checked and its charged
                                        skill fires in round 1 of the simulation, the same as for
                                        the enemy roster, team roster and healer cards. Both fields
                                        are editable, so you can turn a detected charge off to see
                                        how the ship fares without its first-turn burst, or set a
                                        charge count by hand on a manually-configured card with no
                                        ship attached.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Which card gets highlighted:
                                        </span>{' '}
                                        the &ldquo;Best ship configuration&rdquo; badge now goes to
                                        the highest{' '}
                                        <span className="font-semibold">damage absorbed</span>, not
                                        the highest Theoretical EHP &mdash; so for the same inputs a
                                        different card can be marked best than before, and the
                                        &ldquo;Compared to best&rdquo; percentage beside it is
                                        measured on that same figure. When the measured figures tie
                                        &mdash; which they do whenever there is no enemy pressure at
                                        all, and whenever every configuration survives the whole
                                        window &mdash; the badge falls back to{' '}
                                        <span className="font-semibold">Theoretical EHP</span>, so
                                        the zero-pressure page you first land on still ranks on the
                                        static estimate, the way it always did. Rounds survived is
                                        the last resort after that, not the first: damage absorbed
                                        already grows with rounds, so rounds only ever speak when it
                                        ties &mdash; and with no enemy configured they speak
                                        backwards, since the fight ends when a ship destroys the
                                        practice target, which makes the hardest hitter show the
                                        FEWEST rounds.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            A Defense buff does not move the headline:
                                        </span>{' '}
                                        Defense mitigation is excluded from damage absorbed by
                                        design, so raising Defense changes{' '}
                                        <span className="font-semibold">Rounds survived</span> and
                                        the &ldquo;Reached the ship&rdquo; sub-total (and
                                        Theoretical EHP), and only moves damage absorbed insofar as
                                        the extra hits it survives &mdash; a whole extra round, or
                                        just one more attacker&apos;s hit on the round it dies
                                        &mdash; bring more incoming fire with them.
                                    </p>
                                    <p className="text-theme-text">
                                        <span className="text-primary">The ship fights back:</span>{' '}
                                        the defender takes its own turns rather than standing still,
                                        so its self-buffs and self-repair fire for real, and a
                                        high-attack build that kills an attacker partway through the
                                        fight lowers its own incoming pressure for every round after
                                        that. That means a ship can out-measure another with a
                                        stronger defensive kit on paper simply by hitting back
                                        harder &mdash; an accepted, real consequence of measuring
                                        survivability with the actual engine instead of a static
                                        formula.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Healing Calculator
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Calculate how much a supporter ship actually keeps a target
                                        alive. The Healing Calculator runs on the same combat engine
                                        as the DPS Calculator, including its random rolls (crits,
                                        debuff landing), so repeat runs of the same setup can differ
                                        a little round by round.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Parsed Heal / Shield / Cleanse Abilities:
                                        </span>{' '}
                                        When you select a healer, its heal, shield, and cleanse
                                        abilities are auto-filled from the skill text and shown in
                                        the per-skill ability editor. Heals scale from the
                                        configured basis (the caster&apos;s max HP, Attack, or
                                        Defense, or the recipient&apos;s max HP) by the parsed
                                        percentage; shields and cleanse counts are editable too.
                                        Heal modifier, Outgoing Repair, and Incoming Repair all feed
                                        in as separate multipliers. Support ships that shorten
                                        debuff durations rather than removing them outright —
                                        Heliodor (reducing its own or all allies&apos; active debuff
                                        durations by 1 turn when directly damaged) and Pestilence
                                        (reducing all allies&apos; active debuff durations by 1 turn
                                        after it inflicts a debuff) — are modeled too: each affected
                                        debuff loses a turn (a debuff reduced to zero expires
                                        early), and the effect is tallied in the round&apos;s
                                        Cleanses count.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Heal Target &amp; Enemy Team:
                                        </span>{' '}
                                        Pick what the healer is keeping alive — the healer itself,
                                        another of your ships, or a manual stat line — then build an
                                        enemy team that bombards it each round. A ship with a damage
                                        ability hits the target; a support ship buffs the team.
                                        Enemies can be real ships (their charged skills produce
                                        realistic damage spikes, and they apply their real debuffs
                                        and damage-over-time effects to the target — which tick for
                                        damage each round — and buff themselves and their team with
                                        their own abilities) or quick manual attack/defense lines.
                                        Each enemy has an affinity selector matched against the
                                        target&apos;s affinity to scale their incoming damage. An
                                        enemy you pick from your ships also attacks with its own
                                        targeting and pattern, so an area attacker hits every cell
                                        its pattern covers rather than a single ship. A hover-gated
                                        round status panel beside the Healing Over Time chart shows,
                                        for the hovered round and grouped per healer config, the
                                        healer&apos;s own active buffs as well as which self-buffs
                                        are active on each enemy and which debuffs or DoTs they have
                                        landed on the target.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Board slots:</span> the
                                        healer, the heal target, every team ship and every enemy
                                        picks the slot it fights from (column 4 is the front), which
                                        affects targeting patterns and adjacency. Two ships on your
                                        side cannot share a slot &mdash; choosing an occupied one
                                        swaps them. Separate healer configs may share a slot, since
                                        each is simulated on its own board. Ships you have not
                                        placed start on sensible defaults: the heal target is placed
                                        inside the healer&apos;s support pattern where one exists.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Heals follow the healer&apos;s pattern:
                                        </span>{' '}
                                        a repair is aimed from the healer&apos;s own slot and covers
                                        exactly the cells its support pattern reaches, just as in
                                        game. An ally standing outside that pattern receives{' '}
                                        <span className="font-semibold">nothing</span> &mdash; not a
                                        reduced amount, nothing at all &mdash; and a healer whose
                                        pattern only covers its own cell cannot heal anyone else
                                        from there. Because a silent zero looks like a broken
                                        calculator, the page raises a placement warning naming every
                                        ally that is currently out of reach, so move that ally onto
                                        a covered cell or move the healer. One cast can also cover
                                        several allies at once, which is why healing is reported per
                                        ally.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Skills that name the worst-hurt ally:
                                        </span>{' '}
                                        a repair whose text names <em>which</em> ally it helps
                                        &mdash; Pallas, Volk and Valkyrie in the current roster
                                        &mdash; ignores the pattern and repairs the ally with the
                                        lowest share of health remaining wherever it stands. The
                                        caster is never that ally, so with no other ally alive the
                                        repair lands on nobody. An out-of-reach placement warning
                                        does not apply to these repairs.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Healing by ally:</span> under
                                        the charts, a breakdown table lists effective healing and
                                        overheal for each ship a repair actually landed on, with the
                                        heal target marked as the primary row (it is the ship the
                                        summary and the charts follow). Ships are counted here by
                                        what they received, whereas the healer&apos;s own summary
                                        counts what it produced regardless of where it went &mdash;
                                        so the rows deliberately do not add up to the healer&apos;s
                                        total, and a row can even show healing on a round the healer
                                        itself produced none, because a team-mate&apos;s repair
                                        landed. An ally missing from the table received nothing.
                                        Shields and cleanses have no per-ally figure and stay on the
                                        healer&apos;s summary. Only your own ships are listed: an
                                        enemy that repairs itself off its own damage still does so
                                        in the fight, but it is never counted as healing for your
                                        team (neither here nor in Team Healing).
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Enemies are real ships and can be destroyed:
                                        </span>{' '}
                                        each enemy carries its own HP, Defense and Security, all
                                        editable (a ship you pick fills them from its stats). Its
                                        Defense decides how much damage your healer&apos;s attack
                                        actually does to it &mdash; which matters for skills that
                                        repair or shield for a share of the damage they deal &mdash;
                                        and its Security resists debuffs your side aims at it. Kill
                                        an enemy and it stops attacking for the rest of the run, so
                                        the incoming damage your healer has to out-heal drops as the
                                        fight goes on.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            An empty enemy team measures pure output:
                                        </span>{' '}
                                        you can remove every enemy. Nothing then shoots back, so
                                        your heal target stays at full health and every point of
                                        repair is counted as overheal &mdash; which is exactly how
                                        to read a healer&apos;s ceiling without survival getting in
                                        the way. Your healer&apos;s own numbers do not change when
                                        you do this: the calculator stands in a practice target
                                        carrying the same HP, Defense and Security a freshly added
                                        enemy card has, just with no attack and no skills. Because
                                        its Defense is real, skills that repair or shield for a
                                        share of the damage they deal keep measuring against the
                                        same basis they would against a default enemy, so emptying
                                        the team changes only the damage coming at you. The practice
                                        target can still be destroyed, just like a real enemy at
                                        those stats.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Enemy Hacking &amp; Heal-Target Security:
                                        </span>{' '}
                                        Each enemy has a Hacking stat, and the heal target has a
                                        Security stat. An enemy&apos;s debuffs — both timed effects
                                        and damage-over-time — land based on its Hacking versus the
                                        target&apos;s Security: the higher the enemy&apos;s Hacking
                                        over the target&apos;s Security, the more reliably its
                                        debuffs stick (and high enough Security can shrug them off
                                        entirely). The exact landing chance is (enemy Hacking −
                                        target Security), clamped to a 0–100% range. Affinity moves
                                        the Hacking side of that comparison before it is made: an
                                        enemy at an affinity advantage over the heal target rolls
                                        with 25% more Hacking, and one at a disadvantage with 25%
                                        less. Defaults: a freshly added manual enemy starts at 200
                                        Hacking (picking an enemy ship fills Hacking from the
                                        ship&apos;s stats), and the target&apos;s Security defaults
                                        to 0 — so debuffs land at full chance until you raise the
                                        target&apos;s Security.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Effective Healing vs Overheal:
                                        </span>{' '}
                                        Each round the simulation tracks the target&apos;s HP and
                                        applies incoming damage and healing in turn order. Healing
                                        that would push the target above its max HP is counted as
                                        overheal, so you see the difference between raw healing
                                        output and the healing that actually mattered.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">
                                            Shields and Heal-Over-Time:
                                        </span>{' '}
                                        Shields build an absorption pool on the target (capped at
                                        its max HP) that soaks incoming damage before HP is touched,
                                        and does not expire. Repair Over Time effects tick at the
                                        holder&apos;s turn, repairing a percentage of the
                                        holder&apos;s own max HP per stack. Every Repair Over Time
                                        and Power Infused Nanobots grant is its own copy with its
                                        own timer, so overlapping grants all tick or apply. Crit
                                        heals resolve on their own crit rolls, separate from any
                                        damage crits.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Damage-Based Sustain:</span>{' '}
                                        Some ships repair or gain shields based on a percentage of
                                        the damage they deal — lifesteal-style sustain (including,
                                        for some ships, from damage-over-time ticks such as
                                        Corrosion and Inferno) and burst-triggered heals — or based
                                        on the damage they take, like shield-on-hit. These are now
                                        simulated in the Healing Calculator too, applied as the
                                        damage is dealt or taken round by round. Event-reactive
                                        shields and heals — such as gaining a shield when an enemy
                                        is debuffed or when the ship inflicts Stasis — fire from
                                        their real triggers as well.
                                    </p>
                                    <p className="text-theme-text mb-2">
                                        <span className="text-primary">Survival Metric:</span> The
                                        summary reports how many rounds the target survives — or the
                                        round it is destroyed if incoming damage outpaces healing —
                                        so you can tell at a glance whether a healer keeps its
                                        charge standing.
                                    </p>
                                    <p className="text-theme-text">
                                        <span className="text-primary">Team Healers:</span> Add team
                                        ships and their parsed heals, shields, and cleanses
                                        contribute on their own turns, alongside reactive heal
                                        triggers (such as a ship reacting when it critically repairs
                                        an ally). The timeline chart shows HP, shield pool, incoming
                                        damage, and effective healing per round, with a cumulative
                                        comparison between configurations.
                                    </p>
                                    <p className="text-theme-text">
                                        <span className="text-primary">
                                            Per-Round Healer Overview:
                                        </span>{' '}
                                        Hover any round on the Healing Over Time chart to see every
                                        config&apos;s output for that round in the chart&apos;s
                                        hover card — direct heal, heal-over-time, shield granted,
                                        effective vs overheal, cleanses, and the incoming damage /
                                        target HP% each faced — with charged and crit badges.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Damage Deconstruction
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Work a hit you saw in battle back to the enemy&apos;s
                                        defence. Results update as you type, so there is no
                                        calculate button.
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Inputs:</strong> start with the observed hit,
                                            then fill in the attacker (attack, skill %, pen, crit
                                            and attack or outgoing buffs) and the defender (defence
                                            buffs and incoming damage). Remember affinity on the
                                            attacker.
                                        </li>
                                        <li>
                                            <strong>Building the hit:</strong> each row shows the
                                            hit after one step, on a shared scale. Steps that change
                                            nothing are shown as a thin skipped line. The last row
                                            splits what you saw from what defence ate.
                                        </li>
                                        <li>
                                            <strong>Back to their defence:</strong> the damage
                                            reduction is traced through the defence curve, undoing
                                            your pen and their defence buffs, to the estimated
                                            defence in the big number. Pen and defence-buff steps
                                            only appear when you use them.
                                        </li>
                                        <li>
                                            <strong>Can&apos;t be explained:</strong> if the hit you
                                            saw is at or above what it would deal with no defence,
                                            something is missing, such as a crit, a buff or the
                                            skill %. The card says how far over it is.
                                        </li>
                                    </ul>
                                    <p className="text-theme-text mt-3 mb-2">
                                        <strong>Defender mode:</strong> switch the mode at the top
                                        of the sidebar to work a hit you took back to the
                                        attacker&apos;s attack and crit damage. The mode is kept in
                                        the page address, so you can share it.
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Inputs:</strong> enter the hit you took and
                                            whether it was a crit, your defence (or pick one of your
                                            ships) with your buffs, and the attacker&apos;s skill %.
                                            Picking the attacking ship fills the skill % from its
                                            active or charged skill. Their pen is a guess, so leave
                                            it at 0 if you are unsure.
                                        </li>
                                        <li>
                                            <strong>One crit:</strong> a crit alone only gives
                                            attack times crit multiplier. The chart shows every
                                            attack and crit damage pair that fits; drag the slider
                                            to read off the attack for a given crit damage. The
                                            shaded area is below the picked ship&apos;s level 60
                                            attack, where it probably is not.
                                        </li>
                                        <li>
                                            <strong>A crit and a non-crit:</strong> add a hit from
                                            the same skill that did not crit and both numbers are
                                            solved. The crit damage comes straight from the ratio of
                                            the two hits, so it needs no defence or pen guess. If
                                            you wear Hardened, enter its crit damage reduction so
                                            the ratio comes out right.
                                        </li>
                                        <li>
                                            <strong>Non-crit only:</strong> untick the crit box to
                                            get the attack directly.
                                        </li>
                                    </ul>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        JSON Diff Calculator
                                    </h4>
                                    <p className="text-theme-text">
                                        Compare two game data exports to identify changes in your
                                        account, ships, gear, or engineering stats between different
                                        time periods.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Speed Calculator
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Calculate speed values with various modifiers. Switch
                                        between two modes; the ship and the speed buffs stay the
                                        same when you do:
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Final speed:</strong> Enter a base speed and
                                            modifiers to see the final speed and a ladder showing
                                            what each buff adds or removes
                                        </li>
                                        <li>
                                            <strong>Base needed:</strong> Enter a target speed range
                                            and modifiers to find the base speed that reaches it.
                                            Leave the minimum or maximum empty for no limit. The
                                            range is in whole numbers that land inside your target,
                                            and a band shows where your ship sits against it
                                        </li>
                                    </ul>
                                    <p className="text-theme-text mt-2">
                                        Pick speed buffs and debuffs from the game&apos;s named buff
                                        list — relevant speed buffs are surfaced at the top. Picking
                                        a ship fills in the buffs its own skills give; a buff that
                                        two of its skills grant counts once.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Chrono Reaver Calculator
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Compare how fast ships reach their charged skill with the
                                        Chrono Reaver implant. Set one number of rounds for the
                                        whole fight; every ship is simulated over the same rounds.
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Ships:</strong> Add ships in the sidebar. Only
                                            the selected ship is expanded; the others show a
                                            one-line summary. Picking a ship fills in its charges
                                            and skill damage from its skill text.
                                        </li>
                                        <li>
                                            <strong>Ranking:</strong> The ship that fires its
                                            charged skill in the fewest rounds comes first. A tie
                                            goes to the higher average damage per round, and a ship
                                            that never charges comes last. The big number is the
                                            best ship&apos;s rounds per charged skill.
                                        </li>
                                        <li>
                                            <strong>Reading the lanes:</strong> Each lane is one
                                            ship, round by round. The hexagon shows the action (a
                                            filled one is the charged skill), the stacked bars show
                                            the charge meter, and a purple +1 marks a Chrono charge
                                            that landed. A red × is a proc wasted because the meter
                                            was already full. The thin row underneath marks where
                                            the charged skill would land without Chrono. Hover or
                                            focus a round for its charges, damage and running total.
                                        </li>
                                    </ul>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Bounty Credits
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Ranks every bounty level by credits earned per run, per
                                        energy or per minute. Each win pays fixed credits plus one
                                        gear piece; the calculator adds the expected value of the
                                        gear you sell.
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Auto-sell filter:</strong> works like the
                                            in-game one: a piece is sold if it matches both the star
                                            ranks and the rarities you pick. 5 stars and Epic sells
                                            only 5-star epics. A group you leave empty matches all;
                                            with both empty, only the sets you always sell are sold.
                                        </li>
                                        <li>
                                            <strong>Always sell sets:</strong> sets you dump
                                            regardless of rank. Every set a level can drop has the
                                            same chance; level 33 adds the abyssal set.
                                        </li>
                                        <li>
                                            <strong>Extra credits %:</strong> Credit License, VIP
                                            and other bonuses added together. They boost the bounty
                                            reward, not gear sales.
                                        </li>
                                        <li>
                                            <strong>Seconds per fight:</strong> needed for credits
                                            per minute; override single levels in the table.
                                        </li>
                                        <li>
                                            <strong>Background battles:</strong> 10% cheaper energy;
                                            time per battle comes from the tier you earned on that
                                            level, and the fastest three tiers add a bonus gear drop
                                            every 20/15/10 battles.
                                        </li>
                                    </ul>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Rank-Up Calculator
                                    </h4>
                                    <p className="text-theme-text mb-2">
                                        Counts how many of your imported common and uncommon ships
                                        can reach rank 6 and level 60 with your XP bits and
                                        mainframes.
                                    </p>
                                    <ul className="text-theme-text list-disc pl-4 space-y-1">
                                        <li>
                                            <strong>Rank-ups:</strong> going from rank N to N+1 uses
                                            N fodder ships of rank N. A mainframe of rank N replaces
                                            one fodder ship, but never the ship that ranks up.
                                        </li>
                                        <li>
                                            <strong>XP bits:</strong> each rank-up levels the ship
                                            to the top of its rank (10, 20, 30, 40, 50) and costs
                                            bits; rank 6 is levelled from 50 to 60 with bits alone.
                                            Ships already part-way through their levels only pay for
                                            what is left, and that remainder is an estimate.
                                        </li>
                                        <li>
                                            <strong>Plan:</strong> the most-levelled ships rank up,
                                            mainframes are used as fodder before ships, and the page
                                            shows what one more ship would need.
                                        </li>
                                    </ul>
                                </div>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Use Cases</h4>
                                <ul className="text-blue-100 space-y-2">
                                    <li>
                                        Test theoretical builds without changing your actual ship
                                        configurations
                                    </li>
                                    <li>
                                        Compare stat trade-offs (e.g., more defense vs. more HP)
                                    </li>
                                    <li>Analyze combat logs to understand battle outcomes</li>
                                    <li>Track account progression over time with JSON Diff</li>
                                    <li>
                                        Plan speed tuning to ensure your ships act in the desired
                                        order
                                    </li>
                                </ul>
                            </div>
                        </div>

                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Recruitment Calculator</h3>
                            <p className="text-theme-text">
                                Calculate the probability of obtaining specific ships from different
                                beacon types.
                            </p>

                            <div className="space-y-4">
                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Beacon Types
                                    </h4>
                                    <p className="text-theme-text">
                                        The calculator supports all beacon types: Public,
                                        Specialist, Expert, and Elite. Each beacon type has
                                        different rarity pools and drop rates.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Your Combined Chance
                                    </h4>
                                    <p className="text-theme-text">
                                        Enter the beacons you own and the big number is your chance
                                        of getting a target ship if you spend all of them. Each
                                        beacon type is calculated on its own, with pity and rate-ups
                                        included, and the results are combined. With several targets
                                        set to &quot;All of them&quot;, beacons cannot be combined
                                        this way, so it shows your best single beacon instead. With
                                        no beacons entered it shows the fewest pulls for a 90%
                                        chance.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">Odds Chart</h4>
                                    <p className="text-theme-text">
                                        One curve per beacon that can drop your target shows how the
                                        chance grows with pulls, on a log scale. Dashed lines mark
                                        90% and 99%, a dot marks where each curve reaches 90%, and a
                                        ringed dot marks what you own. A pity guarantee shows as a
                                        jump to 100%. Beacons are listed below the chart, fewest
                                        pulls for 90% first.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Faction Events
                                    </h4>
                                    <p className="text-theme-text">
                                        During faction events, ships from the selected faction have
                                        their pull weight multiplied (selectable 10x or 20x) in
                                        specialist beacons. This multiplier stacks on top of the
                                        affinity weighting: within a rarity, every non-antimatter
                                        ship already carries 10x the weight of an antimatter ship,
                                        and a featured-faction ship is multiplied again on top of
                                        that.
                                    </p>
                                </div>

                                <div className="card">
                                    <h4 className="font-semibold text-primary mb-2">
                                        Individual Event Ships
                                    </h4>
                                    <p className="text-theme-text">
                                        Configure individual event ships with custom drop rates or
                                        pity thresholds to accurately calculate probabilities during
                                        special events.
                                    </p>
                                </div>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Use Cases</h4>
                                <ul className="text-blue-100 space-y-2">
                                    <li>
                                        Plan beacon spending by calculating odds for target ships
                                    </li>
                                    <li>
                                        Evaluate whether faction events are worth pulling for
                                        specific ships
                                    </li>
                                    <li>Calculate cumulative probability across multiple pulls</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Encounter Notes Section */}
                    <section id="encounters" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Encounter Notes
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Track Your Battle Encounters
                            </h3>
                            <p className="text-theme-text">
                                Document enemy compositions, strategies, and notes for various game
                                encounters. Your personal encounter notes are stored privately.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Create notes for Faction Ops, Story missions, etc.</li>
                                    <li>Record enemy ship compositions and stats</li>
                                    <li>Document successful strategies</li>
                                    <li>Add custom notes and observations</li>
                                    <li>
                                        Option to share encounters publicly to the Shared Encounters
                                        page
                                    </li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tip</h4>
                                <p className="text-yellow-100">
                                    Use Encounter Notes to build a personal knowledge base of
                                    challenging content. This is especially valuable for weekly
                                    rotating Faction Ops or event encounters.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Shared Encounters Section */}
                    <section
                        id="shared-encounters"
                        className="space-y-4 [counter-increment:section]"
                    >
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Shared Encounters
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">
                                Community-Shared Fleet Formations
                            </h3>
                            <p className="text-theme-text">
                                Browse encounters shared by other players to learn strategies and
                                fleet compositions for challenging content.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Browse all publicly shared encounters</li>
                                    <li>Search by name or description</li>
                                    <li>
                                        Vote on encounters to help surface the most helpful
                                        strategies
                                    </li>
                                    <li>View enemy compositions and recommended teams</li>
                                    <li>Learn from community-proven strategies</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    How to Share Your Encounters
                                </h4>
                                <ol className="text-theme-text list-decimal pl-4 space-y-1">
                                    <li>Create an encounter in your personal Encounter Notes</li>
                                    <li>Toggle the &quot;Share publicly&quot; option</li>
                                    <li>
                                        Your encounter will appear in the Shared Encounters page for
                                        others to view
                                    </li>
                                </ol>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Pro Tip</h4>
                                <p className="text-blue-100">
                                    Check Shared Encounters before attempting difficult content like
                                    Faction Ops bosses. The community voting system helps identify
                                    the most effective strategies.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Statistics Section */}
                    <section id="statistics" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Statistics
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Fleet and Gear Analytics</h3>
                            <p className="text-theme-text">
                                The Statistics page provides a comprehensive analytics dashboard to
                                understand your collection at a glance. View detailed breakdowns
                                with charts and metrics across four tabs.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Ships Tab</h4>
                                <p className="text-theme-text mb-2">
                                    Analyze your ship collection with filters by role and rarity:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Total ships, average level, max level count</li>
                                    <li>Total refits and average refits per ship</li>
                                    <li>Ships with implants percentage</li>
                                    <li>Fully geared vs. ungeared ships</li>
                                    <li>Rarity distribution (pie chart)</li>
                                    <li>Role distribution (bar chart)</li>
                                    <li>Level distribution histogram</li>
                                    <li>Ships by faction breakdown</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Gear Tab</h4>
                                <p className="text-theme-text mb-2">
                                    Analyze your gear inventory with filters by set, main stat, and
                                    rarity:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Total gear pieces and equipped percentage</li>
                                    <li>Average level and star level</li>
                                    <li>Most common set bonus and main stat</li>
                                    <li>Top 10 gear sets distribution</li>
                                    <li>Main stat distribution with category colors</li>
                                    <li>Rarity and star level distributions</li>
                                    <li>Slot distribution across gear types</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Implants Tab</h4>
                                <p className="text-theme-text mb-2">
                                    Analyze your implant collection with filters by type and rarity:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Total implants and equipped percentage</li>
                                    <li>Types available (Minor, Major, Ultimate)</li>
                                    <li>Rarity distribution</li>
                                    <li>Type distribution breakdown</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Engineering Tab</h4>
                                <p className="text-theme-text mb-2">
                                    Analyze your engineering investment across roles:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Total engineering points invested</li>
                                    <li>Average points per role</li>
                                    <li>Most invested role identification</li>
                                    <li>Warning for roles with zero investment</li>
                                    <li>Points by role (horizontal bar chart)</li>
                                    <li>Point distribution by stat type (stacked bar chart)</li>
                                    <li>Detailed investment table by role and stat</li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-blue-900/50 border border-blue-700">
                                <h4 className="font-semibold text-blue-200 mb-2">Use Cases</h4>
                                <ul className="text-blue-100 space-y-2">
                                    <li>
                                        Identify gaps in your collection (undergeared ships,
                                        underinvested roles)
                                    </li>
                                    <li>Track progress toward collection goals</li>
                                    <li>Find which gear sets you have the most/least of</li>
                                    <li>Ensure balanced engineering investment across roles</li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Simulation Section */}
                    <section id="simulation" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Simulation
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Battle Simulation</h3>
                            <p className="text-theme-text mb-4">
                                The simulation page allows you to test different gear and implant
                                configurations without permanently changing your ships.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Features</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Select any ship from your fleet</li>
                                    <li>Choose a role to simulate (Attacker, Defender, etc.)</li>
                                    <li>Temporarily swap gear pieces to test alternatives</li>
                                    <li>Temporarily swap implants to test different setups</li>
                                    <li>See real-time stat updates as you make changes</li>
                                    <li>
                                        Compare current vs. temporary configuration side-by-side
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Simulation Results
                                </h4>
                                <p className="text-theme-text mb-2">
                                    Results show role-specific metrics based on the selected role:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Attacker:</strong> DPS, crit rate, crit damage
                                    </li>
                                    <li>
                                        <strong>Defender:</strong> Effective HP, damage reduction,
                                        survival rounds
                                    </li>
                                    <li>
                                        <strong>Supporter:</strong> Healing output, heal modifiers
                                    </li>
                                    <li>
                                        <strong>Debuffer:</strong> Hacking effectiveness, DPS
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Equip Changes</h4>
                                <p className="text-theme-text">
                                    After testing, you can permanently equip your temporary gear
                                    configuration with one click. The simulation will show you which
                                    ships will lose gear if you proceed.
                                </p>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">Pro Tips</h4>
                                <ul className="text-yellow-100 space-y-2">
                                    <li>
                                        Use simulation to test gear before committing to expensive
                                        upgrades in-game
                                    </li>
                                    <li>
                                        Compare different set bonuses to see which provides better
                                        results for your role
                                    </li>
                                    <li>
                                        Access simulation quickly via the &quot;Simulator&quot;
                                        option in ship dropdown menus
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* Combat Simulator Section */}
                    <section
                        id="combat-simulator"
                        className="space-y-4 [counter-increment:section]"
                    >
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Combat Simulator
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Round-by-Round Battles</h3>
                            <p className="text-theme-text mb-4">
                                The Combat Simulator pits two squads against each other on the hex
                                board and plays out the whole fight, round by round. Either side can
                                hold any unit in the game, so you can stage matchups against ships
                                you do not own and watch exactly how they unfold.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Setting Up</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Place ships on the two placement boards — your team on one,
                                        an enemy team on the other
                                    </li>
                                    <li>
                                        Click a cell to select it, then pick any unit in the game
                                        and choose a version of it; click a placed ship to remove it
                                    </li>
                                    <li>
                                        Versions are your own copies of that unit, an R0 level 60
                                        reference, and — for units whose refit data has been loaded
                                        — a fully refitted one. A reference version carries no gear,
                                        so the fight shows what the unit itself does — your
                                        engineering bonuses still apply
                                    </li>
                                    <li>
                                        Each of your own ships fights with its real geared, refit,
                                        and engineering-resolved stats
                                    </li>
                                    <li>
                                        Run the simulation once you have at least one ship on each
                                        team
                                    </li>
                                    <li>
                                        &quot;Copy to enemy&quot; / &quot;Copy to your team&quot;
                                        duplicates a whole board — ships and any stat overrides —
                                        onto the other side
                                    </li>
                                    <li>
                                        The Board control in the toolbar switches both teams between
                                        the normal 12-cell board and the small grid: the middle cell
                                        and the six around it. On the small grid, ships standing
                                        elsewhere move to the nearest free cell, and the battle is
                                        shown on the small grid too
                                    </li>
                                    <li>
                                        The small grid holds 7 ships per team, so a team with more
                                        has to lose some before you can switch; a loaded encounter
                                        that does not fit keeps the ships already on small-grid
                                        cells first, fills the free cells from the rest, and says
                                        how many were left out
                                    </li>
                                    <li>
                                        Switch the enemy board from Team to Bounty boss and use its
                                        Encounter option to load a bounty boss fight in place of a
                                        team: Fenri Khaliriz (level 32) alone, or Abyssal Fenri
                                        Khaliriz (level 33) with two Torpedoes, or Mamma Maglienza
                                        (level 32) with three level 124 Capo escorts, or Abyssal
                                        Mamma Maglienza (level 33) with three level 135 Capo
                                        escorts, or General Colosso (level 32) with three level 124
                                        Major Grand escorts, or Abyssal General Colosso (level 33)
                                        with four level 135 Major Grand escorts, or Eelun Naphula
                                        (level 32) with two Sitri, Beleth and Corson, or Abyssal
                                        Eelun Naphula (level 33) with two level 135 Sitri, Beleth
                                        and Corson. Mamma fills four cells at level 32 and two at
                                        level 33, each Capo one, Colosso fills four cells and each
                                        Major Grand one, and Eelun fills four cells and each escort
                                        one, so the rest of the enemy board stays closed and none of
                                        them can be moved or removed alone. Shift+Click still opens
                                        the stat editor on each. The enemy squad leader is replaced
                                        by a note that bosses have none. Killing the boss wins the
                                        fight even with escorts left standing. Mamma and the Capos
                                        hit a whole row of your team: the fullest row for Mamma, the
                                        emptiest for the Capos. Encounters need the normal board;
                                        None brings the empty board back
                                    </li>
                                    <li>
                                        Abyssal Fenri Khaliriz: he starts with two Torpedoes beside
                                        him, and his charged skill sets Torpedoes that have blown up
                                        back in place. Each end of round he stuns the enemy with the
                                        highest Defense for a turn, and he cleanses most of his
                                        debuffs once he carries six or more. He heals and gains
                                        Attack Up whenever one of your ships dies, and takes half
                                        damage from damage over time and Bombs. He cannot be
                                        controlled
                                    </li>
                                    <li>
                                        Abyssal Mamma Maglienza: she fills two cells and each of her
                                        three Capos one. She takes 30% less damage from direct hits
                                        for every Capo still alive, so killing the Capos first
                                        matters, and no damage reduction cap applies to bounty
                                        bosses. She hits the row with the most ships and, once her
                                        attack lands, strips a buff from each ship in it. She heals
                                        whenever any ship dies and grows stronger each time she
                                        attacks. The Capos hit the row with the fewest ships and
                                        disable whoever kills one with a direct hit for 2 turns
                                    </li>
                                    <li>
                                        Abyssal General Colosso: four level 135 Major Grands escort
                                        him and each Marks the ships it hits, skipping ships that
                                        are already Marked and ignoring Taunt. His charged skill
                                        also puts Kill Command on your highest-attack ship, which
                                        every living Major Grand hits at the end of the round. If he
                                        used his charged skill, all destroyed allies come back at
                                        the end of the round. A destroyed Major Grand shields him,
                                        he grows stronger for each destroyed ally and gains Enrage
                                        Damage every turn, and he takes half damage from Corrosion
                                    </li>
                                    <li>
                                        Abyssal Eelun Naphula: her active and charged skills shield
                                        every ally and put Acidic Decay on your whole team, and her
                                        charged skill also revives Beleth and gives every other ally
                                        an extra action at the end of the round. Each time one of
                                        her allies dies she and her allies gain a charge, once per
                                        killing action. Corson makes your ships target him with
                                        Provoke at the start of combat, which lands only on ships
                                        without the affinity advantage, and while he lives every
                                        other ally takes 40% less damage. Beleth cleanses, buffs and
                                        repairs the whole team
                                    </li>
                                    <li>
                                        Torpedo: cannot be damaged, debuffed or purged, and starts
                                        in Stealth. At the end of a round, when it is the front ship
                                        in its row, it blows itself up and hits your front ship in
                                        that row hard, with half damage to the others in the row. It
                                        ignores Defense and cannot crit, and it deals double damage
                                        to Defenders. The log shows it as a self-destruct, and it
                                        counts as an enemy destroyed for your ships, but no ship of
                                        yours gets the kill
                                    </li>
                                    <li>
                                        General Colosso: the Major Grands tag your ships with
                                        Marked, and Colosso hits every Marked ship one by one; if
                                        none are Marked he hits your front ship with splash on its
                                        neighbours. Marked does no damage by itself, it only tells
                                        Colosso whom to hit, and he clears it after the hit. A Major
                                        Grand that already carries two or more debuffs spends its
                                        turn cleansing itself instead of attacking and Marking.
                                        Colosso cannot be controlled, takes no damage over time and
                                        never loses charge
                                    </li>
                                    <li>
                                        Eelun Naphula: her skills shield her whole team and put
                                        Acidic Decay on all your ships, and her charged skill gives
                                        every other ally one more turn at the end of the round. When
                                        one of her allies dies, the team gains a charge, her next
                                        active skill adds a second, shorter Acidic Decay, and each
                                        round she repairs herself for every ally still alive. She
                                        grows stronger every turn, and cannot be controlled or lose
                                        charge. Sitri and Corson hit your front ship with splash
                                        behind it and ignore Defenders, so their attacks go for the
                                        front ship that is not a Defender while one is left; if
                                        every other ship is in Stealth, they hit the Defender.
                                        Beleth buffs the team and recharges her own charged skill so
                                        she casts it every turn once ready. Corson taunts on his
                                        charged skill
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Saving a Setup</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Both boards, every stat override, both squad leaders, the
                                        seed, the run count and the board size are kept as you work
                                        and come back when you reload the page
                                    </li>
                                    <li>
                                        Type a name and press &quot;Save&quot; in the toolbar to
                                        keep a setup you can come back to; saving under a name you
                                        already used replaces that setup
                                    </li>
                                    <li>
                                        Once a run finishes, the toolbar and boards fold into a
                                        one-row strip showing both squads; &quot;Edit setup&quot;
                                        opens them again, and the next run folds them back
                                    </li>
                                    <li>
                                        A setup stores ships by reference rather than as a snapshot
                                        of their stats, so re-gearing a ship changes what every
                                        setup holding it does
                                    </li>
                                    <li>
                                        Ships you no longer own — deleted, re-imported, or belonging
                                        to another profile — are left out when a setup loads, and
                                        the page says how many cells it skipped
                                    </li>
                                    <li>
                                        Loading a setup clears the results on screen, including a
                                        pinned baseline: they describe the boards that produced them
                                    </li>
                                    <li>Saved setups are kept on this device only</li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Editing a Ship&apos;s Stats
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Shift+Click a placed ship, or use the cog icon on its cell,
                                        to open its stat editor and change any of its combat stats
                                        for this simulation only
                                    </li>
                                    <li>
                                        Values are absolute and prefilled from the ship&apos;s
                                        geared stats; overrides are not saved and never touch the
                                        ship&apos;s real gear
                                    </li>
                                    <li>
                                        Overrides sit after gear, refits and engineering, so they
                                        cannot represent a set bonus
                                    </li>
                                    <li>
                                        A cell with an active override shows a &quot;MOD&quot; badge
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Seeded Runs</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Every run is seeded and reproducible — running the same seed
                                        against the same teams always plays out identically; press
                                        &quot;New seed&quot; to get a fresh one
                                    </li>
                                    <li>
                                        The run bar stays at the bottom of the screen with the
                                        matchup summary, the last result, the seed and run count,
                                        and Run. Below the results, the Playback, Compare to
                                        baseline and Stat sweep tabs hold the fight replay, the
                                        baseline comparison and the stat sweep
                                    </li>
                                    <li>
                                        The playback plays the fight turn by turn: Play and Pause,
                                        Previous and Next turn, a button for each round (it shows
                                        that round&apos;s end), and a Slow, Normal or Fast speed.
                                        With focus on the playback, the left and right arrow keys
                                        step a turn and Space plays or pauses. While a turn plays, a
                                        thick line runs from the acting ship to its main target and
                                        thin dashed lines to the ships its splash hits, and buffs,
                                        debuffs and resists float over the ships they reach. Hover
                                        or focus a ship to see its buffs and debuffs and who applied
                                        each; they are exact as of the last round end. Click a ship
                                        to pin its round, and read the round&apos;s events beside
                                        the boards on wide screens
                                    </li>
                                    <li>
                                        A fight lasts at most 30 rounds. If both teams still have a
                                        ship standing when the last round ends, the enemy wins, as a
                                        timeout is a defeat in the game. When both teams lose their
                                        last ship in the same round, the side that dealt the final
                                        killing blow wins (a dying ship&apos;s counter or reaction
                                        that kills the last opposing ship wins it for that side), so
                                        every fight has a winner
                                    </li>
                                    <li>
                                        Raise the run count to repeat the fight over that many
                                        consecutive seeds and see an aggregate — win rate, fight
                                        length, each side&apos;s top damage, and a per-ship table of
                                        average damage and healing grouped by team — and the first
                                        seed plays back straight away
                                    </li>
                                    <li>
                                        A single seeded run reproduces one fight; the aggregate over
                                        a seed set is what you use to compare two configurations.
                                        Click any square in the seed strip above the playback to
                                        open that one fight&apos;s round-by-round playback; blue
                                        squares are your wins, red ones the enemy&apos;s
                                    </li>
                                    <li>
                                        Multi-seed runs show their progress as they go and can be
                                        cancelled at any point; cancelling leaves the previously
                                        displayed results untouched
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Comparing Against a Baseline
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        After a multi-seed run, pin it as a baseline from the run
                                        bar; then change stats and run again to compare in the
                                        &quot;Compare to baseline&quot; tab
                                    </li>
                                    <li>
                                        While a baseline is pinned, the seed and run count are fixed
                                        so both configurations face the same seed set
                                    </li>
                                    <li>
                                        The aggregate is the comparison and a single seed is a
                                        reproduction
                                    </li>
                                    <li>
                                        A delta that is too small to tell apart from seed-to-seed
                                        luck is labelled &quot;not distinguishable&quot; instead of
                                        a signed number
                                    </li>
                                    <li>
                                        If mean and median rounds moved in opposite directions and
                                        the mean move is itself distinguishable, a note flags the
                                        round-count distribution as skewed and points you to the
                                        median
                                    </li>
                                    <li>
                                        With a baseline pinned, the comparison also lists every seed
                                        where the two configurations picked a different winner;
                                        opening one replays both fights stacked and stepped
                                        together, so the same round of each sits one above the
                                        other. These paired boards show round ends only, since the
                                        two fights&apos; turns do not line up
                                    </li>
                                </ul>
                            </div>

                            <div className="card">
                                <h4 className="font-semibold text-primary mb-2">Stat Sweeps</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Pick one placed ship and one of its stats, give a range, and
                                        the sweep runs a fight at every step in that range and
                                        charts win rate, mean rounds and your side&apos;s total
                                        damage
                                    </li>
                                    <li>
                                        Every step runs the same seed set, and the ship&apos;s
                                        current value is always one of the steps — the marked
                                        reference line — so each step is measured against the ship
                                        you actually have
                                    </li>
                                    <li>
                                        A filled point differs from the current value by more than
                                        seed-to-seed luck can explain at that run count; a hollow
                                        point does not. All-hollow means the sweep found no
                                        difference it can tell apart from luck at that run count — a
                                        real effect smaller than the noise would look the same, so
                                        raise the seed count before concluding the stat does nothing
                                    </li>
                                    <li>
                                        The sweep keeps its own run count, because its cost is steps
                                        multiplied by seeds; the cost preview shows how many battles
                                        the current settings will run
                                    </li>
                                    <li>
                                        A sweep holds every other stat fixed, while a real gear
                                        piece moves several at once — so it answers what a stat is
                                        worth, not what a piece is worth
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Squad Leaders</h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Pick one squad leader per team at the bottom of each
                                        placement board — faction, leader, and upgrade stage (stages
                                        are additive: stage III includes stages I and II)
                                    </li>
                                    <li>
                                        Ally bonuses apply only to ships of the leader&apos;s
                                        faction — a leader with no faction ship on its own team
                                        grants nothing
                                    </li>
                                    <li>
                                        Enemy-targeting effects exist only on legendary leaders at
                                        stage III; they hit every opposing ship, but also require at
                                        least one leader-faction ship on the leader&apos;s own team
                                    </li>
                                    <li>
                                        Leader bonuses are hidden pre-fight modifiers: they fold
                                        into each ship&apos;s fully geared stats before round 1, are
                                        permanent, never appear as buffs, and are never purged,
                                        cleansed, or reset on death
                                    </li>
                                    <li>
                                        A leader&apos;s attack bonus adds together with attack buffs
                                        such as Attack Up, and its outgoing direct damage bonus
                                        multiplies on its own instead of adding to Out. Damage buffs
                                    </li>
                                    <li>
                                        Percentage bonuses to crit rate, crit power and penetration
                                        add as points, the way gear does: +10% Crit Power on a ship
                                        with 50% crit power gives 60%
                                    </li>
                                    <li>
                                        Gelecek&apos;s &quot;repairs after inflicting a debuff&quot;
                                        repairs the ship once per skill that lands a debuff, however
                                        many debuffs that skill lands
                                    </li>
                                    <li>
                                        Frontier Legion&apos;s &quot;attack for each other alive
                                        Legion ally&quot; counts the ship&apos;s living Legion
                                        allies throughout the fight, so it drops as they are
                                        destroyed
                                    </li>
                                    <li>
                                        &quot;Secondary targets&quot; are the other ships an area
                                        attack covers, not its primary target; &quot;while in
                                        Stealth&quot; is checked at each hit
                                    </li>
                                    <li>
                                        Every current leader effect is simulated. An effect the
                                        simulator cannot model is marked &quot;Not simulated&quot;
                                        in the picker preview and listed after each run
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Pre-Fight Ship Passives
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        Some ships have permanent start-of-combat passives that are
                                        applied before round 1: Lionheart grants all adjacent allies
                                        10% of its HP, Centurion gains attack per adjacent ally, and
                                        Enforcer, Defiant, and Stalwart gain their bonuses when
                                        placed adjacent to a Supporter
                                    </li>
                                    <li>
                                        Adjacency uses the placement board&apos;s hex neighbours, so
                                        where you place these ships matters
                                    </li>
                                    <li>
                                        These passives apply after squad-leader bonuses (a leader
                                        that boosts Lionheart&apos;s HP also boosts what it grants),
                                        are hidden and permanent like leader bonuses, and are not
                                        lost when the granting ship is destroyed
                                    </li>
                                    <li>
                                        Ships whose skills state they start combat fully charged
                                        (e.g. Chimei, with enough refits for the passive) begin the
                                        battle with a full charge bar and fire their charged skill
                                        on round 1
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Watching the Battle
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        The outcome (which team wins, and the round it ended) is
                                        shown at the start of the playback controls
                                    </li>
                                    <li>
                                        Pick a round with its numbered button: the boards show how
                                        every ship stands at that round&apos;s end
                                    </li>
                                    <li>
                                        Press Play to watch the fight turn by turn on animated hex
                                        boards, through every round to the end; Pause stops it, and
                                        the Turn arrows step one turn back or forward
                                    </li>
                                    <li>
                                        Each ship&apos;s hex shows its hull, shield and charge bars
                                        and its buff and debuff counts; the acting ship is outlined,
                                        damage, heals and shields pop up as numbers, and a charged
                                        skill shows a banner. The turn order highlights whose turn
                                        it is
                                    </li>
                                    <li>
                                        With reduced motion turned on in your system settings, the
                                        boards jump from turn to turn without the numbers or flashes
                                    </li>
                                    <li>
                                        Click a ship on the board to pin it and open a per-round
                                        detail card with its full breakdown for that round,
                                        including its active buffs and debuffs — Damage over Time
                                        effects (Corrosion, Inferno, and converted-damage DoTs) and
                                        Bombs are listed among the debuffs
                                    </li>
                                    <li>
                                        The event log lists every turn-by-turn action, reaction, and
                                        effect for the selected round, including a cleanse or purge
                                        that found nothing to remove, a duration extension or bomb
                                        countdown cut, and a debuff skipped because the target
                                        already holds a stronger one — see below for details
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Support skill patterns
                                </h4>
                                <p className="text-theme-text mb-2">
                                    Ships with friendly targeting (Allies + a support pattern on
                                    their skill board) grant heals, shields, buffs, and ally charges
                                    only to allies standing on that pattern&apos;s footprint — not
                                    the entire team. This applies to active and charged skill casts
                                    and to reactive passives (such as start-of-round charge grants).
                                    Text that says &quot;(All) allies&quot; means all allies{' '}
                                    <em>in the pattern</em>, not every ship on your roster. A damage
                                    skill that grants a buff without naming who gets it
                                    (Lionheart&apos;s &quot;deals 170% damage and grants Defense Up
                                    II&quot;) gives it to the ship itself and its adjacent allies.
                                </p>
                                <p className="text-theme-text mb-2">
                                    <span className="text-primary">
                                        The one exception &mdash; a named ally:
                                    </span>{' '}
                                    when a skill&apos;s own text names <em>which</em> ally it helps
                                    &mdash; &quot;the ally with the lowest current health
                                    percentage&quot;, &quot;the ally with the most missing
                                    health&quot; &mdash; it reaches that ally wherever it stands,
                                    and the ship&apos;s targeting pattern does not narrow it.
                                    Pallas, Volk and Valkyrie are the ships in the current roster
                                    whose skills read this way, and it applies whether the effect
                                    sits on an active, charged or passive skill. The ally is always
                                    the worst-hurt one by share of health remaining, never the
                                    caster itself &mdash; so if no other ally is alive, the repair
                                    lands on nobody rather than on the caster. Every other
                                    ally-targeted repair, shield, buff, cleanse or charge grant
                                    follows the pattern as described above. Separately, a reactive
                                    skill worded &quot;when an ally &hellip;&quot; (is hit, inflicts
                                    a debuff, critically hits, is purged) also fires on the
                                    ship&apos;s own qualifying action or state, exactly as it would
                                    for a teammate, unless the text explicitly says &quot;another
                                    ally&quot; or &quot;other ally&quot;.
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Combat Log</h4>
                                <p className="text-theme-text mb-2">
                                    The combat log shows a hierarchical record of what happens each
                                    round: attacks, repairs, shields and strips, buffs and debuffs,
                                    damage and Repair Over Time ticks, bomb detonations and
                                    splashes, and deaths.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Area-of-effect attacks and heals:</strong> Every
                                        affected ship is listed individually with its own damage or
                                        heal amount and resulting HP percentage — not just the
                                        primary target. When several rows land on one ship at the
                                        same moment (a ship&apos;s Damage over Time ticks), only the
                                        last of them shows the HP percentage.
                                    </li>
                                    <li>
                                        <strong>Reactions shown in context:</strong> Counterattacks,
                                        on-crit heals, reflects, reactive shields, and other
                                        triggered effects appear nested under the action that caused
                                        them, in the correct turn — not attributed to the reacting
                                        ship&apos;s own turn. A share of a hit that Protection moves
                                        onto a protector is labelled Protection and nests under the
                                        hit it came from, with the protector&apos;s own HP after
                                        each share.
                                    </li>
                                    <li>
                                        <strong>Accurate per-ally heals:</strong> When a ship heals
                                        multiple allies, each ally&apos;s individual heal amount is
                                        shown rather than an even split.
                                    </li>
                                    <li>
                                        <strong>Hit amounts match the target:</strong> An attack row
                                        shows the damage each target was dealt after its own defense
                                        and damage reductions, for the main target and every other
                                        enemy hit alike, and before any shield absorbs it (a row
                                        whose hit met a shield says &quot;shield hit&quot;). Extra
                                        damage a passive adds to the same hit is included in that
                                        row. Where Protection moves part of a hit, the target&apos;s
                                        row shows the share it kept and each protector&apos;s share
                                        has its own row. A hit that Voron, Orel or Hit Mitigation
                                        turns into a Damage over Time effect shows &quot;converted
                                        to DoT&quot; and no number or HP: it landed no direct
                                        damage, and the ticks that follow carry it.
                                    </li>
                                    <li>
                                        <strong>Ticks, strips and splashes have rows:</strong>{' '}
                                        Damage over Time and Repair Over Time ticks are listed at
                                        the start of their holder&apos;s turn, before the ship acts.
                                        A shield strip (APEX, Laika, Malvex) shows how much shield
                                        it removed, and a bomb carrier&apos;s death splash shows the
                                        damage each neighbour took. A ship killed by a DoT tick or a
                                        DoT detonation has no killer named; a Bomb kill names the
                                        ship that planted the Bomb.
                                    </li>
                                    <li>
                                        <strong>Wasted repairs and shields are named:</strong> Heal
                                        and shield rows show what actually landed, and say how much
                                        went nowhere. A repair onto a full HP bar reads &quot;0
                                        (full HP, 5,200 overhealed)&quot; and a shield onto an
                                        already-full shield pool reads &quot;0 (pool full, 8,400
                                        clipped)&quot;, so a grant that had no effect is never
                                        mistaken for one that did — nor for one that never happened.
                                    </li>
                                    <li>
                                        <strong>Buff steals name what moved:</strong> When a ship
                                        steals a buff — Pallas, Thresh and Tithonus can all do this
                                        — the row names the thief, the ship it took from, and the
                                        buff itself, e.g. &quot;stole Protection&quot;. Taking
                                        multiple stacks of the same buff in one steal reads
                                        &quot;stole Protection x2&quot; rather than listing it
                                        twice. A steal that finds nothing to take opens no row at
                                        all.
                                    </li>
                                    <li>
                                        <strong>Buff grants show who cast them:</strong> A buff
                                        entry is attributed to the ship that granted it, with the
                                        ally that received it listed as the target — so a support
                                        ship&apos;s buffs to its allies are credited to that ship,
                                        not just shown against the ally that gained the buff.
                                    </li>
                                    <li>
                                        <strong>Charge state and skill tags:</strong> Each turn
                                        shows the acting ship&apos;s current charge (e.g.
                                        &quot;charge 2/3&quot;) and whether it used its active or
                                        charged skill variant. Charge gains, resets, and
                                        manipulations each appear as explicit lines.
                                    </li>
                                    <li>
                                        <strong>Per-turn stat snapshot:</strong> Each turn has a
                                        collapsible &quot;Stats&quot; row showing the acting
                                        ship&apos;s current modelled HP, attack, defence, crit, crit
                                        power, speed, hacking, and security including active stat
                                        buffs/debuffs (defense penetration shows the base value
                                        only) — so you can verify a buff actually landed.
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Gear Set and Implant Effects
                                </h4>
                                <p className="text-theme-text">
                                    Equipped implant and gear-set special effects are beginning to
                                    apply in the simulator (and now in the DPS calculator too). Each
                                    complete set adds its effect again, as on the stat page: six
                                    Shield pieces are three sets and grant 12% a turn, and the same
                                    goes for Leech, Reflect, Revenge, Hardened and Decimation (a
                                    second Cloaking set adds nothing). Currently supported:{' '}
                                    <strong>Leech</strong> gear set (heals the ship for 15% of all
                                    damage it deals each turn, per set) and the{' '}
                                    <strong>Bloodthirst</strong> implant (on-crit heal for 12%, 17%,
                                    or 20% of damage dealt, depending on rarity). Leech repairs pay
                                    on counter-attack and implant-proc damage too, and the Leech
                                    set, Bloodthirst and Last Wish repairs can crit at the
                                    wearer&apos;s current crit rate and crit power, buffs included.
                                    A repair that heals nothing because its target is at full HP
                                    still counts as a repair. Chance-based procs such as Bloodthirst
                                    are modeled at their expected average frequency. Three
                                    conditional damage implants also apply:{' '}
                                    <strong>Intrusion</strong> (more outgoing damage for each debuff
                                    on the target), <strong>Arcane Siege</strong> (more outgoing
                                    damage while the ship is shielded), and{' '}
                                    <strong>Warpstrike</strong> (more outgoing damage while the ship
                                    is debuffed). All three add to Out. Damage buffs; the squad
                                    leader&apos;s outgoing bonus multiplies separately. Arcane Siege
                                    and the squad leader&apos;s outgoing bonus also apply to
                                    counter-attacks, reactive hits and reflected damage.
                                    Incoming-damage reduction is also modeled:{' '}
                                    <strong>Voidshade</strong> and <strong>Shadowguard</strong>{' '}
                                    (reduced damage while stealthed),{' '}
                                    <strong>Nebula Nullifier</strong> (reduced damage while in
                                    Stasis or Disabled), <strong>Hyperion Gaze</strong> and the{' '}
                                    <strong>Hardened</strong> gear set (reduced incoming
                                    critical-hit damage), <strong>Iridium&apos;s</strong> passive
                                    (reduced crit damage taken, scaling with rarity; only the larger
                                    of Iridium&apos;s passive, Hardened and Hyperion Gaze applies),{' '}
                                    <strong>Vortex Veil</strong> (reduced Inferno and Corrosion
                                    damage), and <strong>Ironclad</strong> (a chance to block a
                                    repeated hit from the same attacker). Neither Ironclad nor
                                    Shadowguard rolls on a share of damage taken through Protection,
                                    and that share does not count as a hit for Ironclad. Damage
                                    reductions combine the way the game combines them: buffs and
                                    debuffs such as Inc. Damage Down add together; ship passive
                                    reductions add together and then multiply with those buffs; each
                                    gear set, implant and squad leader reduction multiplies on its
                                    own; and all of it together can cut a hit by at most 70%, not
                                    counting Defense. Ironclad&apos;s partial block counts toward
                                    that 70% limit; Shadowguard&apos;s full block does not, and
                                    still stops the whole hit. Outgoing-damage amplification is also
                                    modeled: <strong>Menace</strong> (chance to amplify a hit&apos;s
                                    damage on a critical hit), <strong>Giant Slayer</strong> (chance
                                    to amplify a hit&apos;s damage against an enemy with higher
                                    attack) — a Menace or Giant Slayer proc adds to Out. Damage
                                    buffs rather than multiplying them — and{' '}
                                    <strong>Insidiousness</strong> (chance to deal bonus damage when
                                    you inflict a debuff on an enemy. It rolls once for every debuff
                                    you inflict, whether your skill or one of your reactions lands
                                    it, and a damage-over-time stack counts as a debuff. Applied
                                    debuffs, such as Provoke, Concentrate Fire or the Burner
                                    set&apos;s Inferno, never roll. At most one roll succeeds per
                                    skill cast, counting reactions to an enemy&apos;s skill as part
                                    of that skill, and a success hits every enemy that skill
                                    debuffed). <strong>Synaptic Resonance</strong> gains Speed Up
                                    III when an enemy is repaired and adds its crit power points to
                                    the next critical hit only, whether a skill, a counter-attack, a
                                    reactive hit or a passive hit (90% crit power plus 10 is 100%).
                                    Three heal implants are also modeled:{' '}
                                    <strong>Second Wind</strong> (chance to repair itself when it
                                    takes a critical hit), <strong>Nourishment</strong> (stronger
                                    repairs on allies with less HP than the healer), and{' '}
                                    <strong>Vivacious Repair</strong> (chance to double a repair on
                                    an ally below 25% HP), and <strong>Exuberance</strong> (chance
                                    to increase the amount of a repair this unit receives). Charge
                                    manipulation is also modeled: <strong>Chrono Reaver</strong>{' '}
                                    (grants a bonus charge to the carrier&apos;s charged skill every
                                    2nd turn at legendary rarity or every 3rd turn at epic; a unit
                                    in Stasis or Disabled still gets this bonus, but not its usual
                                    charge for the skipped turn). Two damage-over-time gear sets are
                                    also modeled: <strong>Burner</strong> (applies Inferno for 2
                                    turns on every primary target when the ship attacks, so a
                                    whole-battlefield attack such as Curator&apos;s active applies
                                    it on every enemy; an applied Inferno lands without a hacking
                                    roll, failing only when the ship is at an affinity disadvantage
                                    against the target) and <strong>Decimation</strong> (+10% DoT
                                    damage per equipped set, up to +30%, boosting your Inferno and
                                    Corrosion ticks in both the combat simulator and the DPS
                                    calculator). The <strong>Viral</strong> gear set (4 pieces, +25
                                    hacking) makes every DoT the wearer applies with its active or
                                    charged skill last one extra turn; DoTs from passive skills,
                                    gear sets and implants keep their duration, and Bombs keep their
                                    countdown. Five shield sources are also modeled: the{' '}
                                    <strong>Shield</strong> gear set (grants the equipped ship a
                                    shield each turn, 4% of its max HP per set),{' '}
                                    <strong>Adaptive Plating</strong> (grants the ship a shield from
                                    the damage it takes, once per round),{' '}
                                    <strong>Abundant Renewal</strong> (turns over-healing on an ally
                                    into a shield for that ally), and{' '}
                                    <strong>Resonating Fury</strong> (a chance to grant Crit Power
                                    Up to allies it shields), and <strong>Lifeline</strong> (when a
                                    direct hit would drop the ship below 30% HP, it gains a shield —
                                    a flat amount plus 100% of its attack, capped at max HP — before
                                    the hit lands, once per battle). Three more gear-set and implant
                                    effects are also modeled: the <strong>Reflect</strong> gear set
                                    (reflects 7% per set of each incoming hit, splash included, back
                                    at the attacker), the <strong>Revenge</strong> gear set (the
                                    wearer deals increasing damage as its HP drops, up to +25% per
                                    set near death), and the <strong>Smokescreen</strong> implant (a
                                    chance to gain Stealth when directly hit), and the{' '}
                                    <strong>Boost</strong> gear set (each timed buff the wearer
                                    casts itself — on itself or allies, never one an ally gives it —
                                    lasts one extra turn, modeled in both the combat and DPS
                                    simulators; a buff from one of the wearer&apos;s implants, such
                                    as Resonating Fury&apos;s Crit Power Up III, keeps its normal
                                    length). The <strong>Voidfire Catalyst</strong> implant is also
                                    modeled: it increases detonation damage (bomb bursts, Inferno
                                    detonations, and Corrosion detonations) and bomb splash damage
                                    by a percentage based on rarity — its rare and legendary
                                    variants amplify bomb splash damage only. Counterattacks are now
                                    modeled too: one of your ships with a &quot;when directly
                                    damaged&quot; passive (such as <strong>Stalwart</strong>)
                                    retaliates against the attacker for a share of its own attack —
                                    a full hit that can crit and kill. Different counterattackers
                                    have their own triggers: <strong>Nyxen</strong> strikes back
                                    only when its shield is the part that takes the hit, and{' '}
                                    <strong>Centurion</strong> retaliates when it or an adjacent
                                    ally is directly damaged. These reactions now fire for{' '}
                                    <strong>both teams</strong>: enemy ships react when you hit them
                                    too — enemy counterattackers strike back, and enemy on-hit
                                    reactions (self-repairs, defensive buffs, cleanses) fire. Enemy
                                    ships also benefit from their own on-cast shield skills — they
                                    gain shields, absorb your damage, and trigger shield-reactive
                                    abilities — so enemy teams play more like real opponents in
                                    positioned battles. In positioned battles, bomb, Inferno, and
                                    Corrosion <strong>detonation</strong> now lands on each ship the
                                    skill hits individually — every target detonates its own stored
                                    bombs and damage-over-time effects against its own HP, so a
                                    detonation can kill secondary (splash) targets and trigger their
                                    on-death effects, rather than only counting against the primary
                                    target. Timed bombs and Echoing Burst accumulators likewise
                                    burst on each affected ship individually — on both teams — every
                                    ship detonates its own timed bombs and accumulators against its
                                    own HP on its own turn. This per-ship detonation works for{' '}
                                    <strong>both teams</strong>: enemy detonation skills now damage
                                    each of your ships they hit individually too, so an enemy
                                    detonation can kill secondary (splash) targets and trigger their
                                    on-death effects. Ally ships (the non-focus members of your
                                    fleet) also detonate per-victim — each ship they hit detonates
                                    its own stored bombs and damage-over-time effects against its
                                    own HP, so an ally detonation can kill secondary targets and
                                    trigger their on-death effects such as bomb-splash-on-death.
                                    Inferno and Corrosion <strong>damage-over-time ticks</strong>{' '}
                                    likewise resolve per ship — on <strong>both teams</strong>, each
                                    affected ship takes its own DoT damage against its own HP at the
                                    start of its turn (even while in Stasis), so a DoT can wear down
                                    and kill secondary ships and trigger their on-death effects,
                                    instead of only counting against the primary target. In
                                    positioned battles, an area-of-effect attack now triggers the
                                    on-being-hit reactions of <strong>every</strong> ship caught in
                                    the blast — counter-attacks, retaliation buffs, and on-hit
                                    repairs — not just the primary target, on both teams. A few more
                                    ship passives are now modeled too: <strong>Nosorog</strong>{' '}
                                    reflects 16% of the hit back at an attacker that hits it as its
                                    primary target, at most once per incoming attack and its
                                    reactions (never a reflected hit, and not when it is only
                                    splashed by an attack aimed at another ship — an area-of-effect
                                    attack aimed at Nosorog himself still counts; Stalwart&apos;s
                                    counter, Legion Discipline II and Malvex&apos;s shield follow
                                    the same rule), <strong>Chakara&apos;s</strong> charged skill
                                    bypasses part of the enemy&apos;s Defense, and{' '}
                                    <strong>Anemone</strong>, <strong>Panon</strong>,{' '}
                                    <strong>Wusheng</strong>, and <strong>Tormenter</strong> each
                                    take reduced damage under their own stated conditions.{' '}
                                    <strong>Anemone</strong> and <strong>Wusheng</strong> take less
                                    direct damage (from an attacking enemy afflicted with a
                                    damage-over-time effect, and while Stealthed, respectively),{' '}
                                    <strong>Panon</strong> reduces all incoming damage — direct and
                                    damage-over-time — while she has Barrier Recharging, and{' '}
                                    <strong>Tormenter&apos;s</strong> reduction (direct and
                                    damage-over-time) grows the lower her HP falls.{' '}
                                    <strong>Vindicator</strong> retaliates when it resists an enemy
                                    debuff, dealing damage equal to 30% of its own max HP back to
                                    the ship that attempted it. <strong>Protection</strong> (e.g.{' '}
                                    <strong>Meatshield</strong>) now works as a damage transfer
                                    instead of a plain unremovable buff: each stack a living ally
                                    holds intercepts 10% of the direct damage another ally would
                                    take, redirecting that share onto the protector instead — the
                                    redirected share is absorbed against the protector&apos;s own
                                    defense and its own damage reductions (Inc. Damage Down,
                                    passives) rather than the original target&apos;s, so the
                                    attacker&apos;s affinity match-up against the original target is
                                    unaffected. Protection covers all living allies (not only
                                    adjacent ones), allowing any protected ship to intercept damage
                                    for any teammate. When more than one ally holds Protection, the
                                    faster protector intercepts first and only its unabsorbed
                                    remainder cascades to the next. A skill that targets the whole
                                    battlefield (<strong>Curator</strong>) is never redirected, and
                                    neither are Bombs, Echoing Bursts, Bomb death splashes or damage
                                    over time: the ship they land on takes all of it.{' '}
                                    <strong>Lionheart</strong> uses a once-per-round variant: it
                                    gains 10 stacks of Protection at the start of each round, and
                                    after it absorbs the first hit redirected from an ally, it loses
                                    all Protection until the next round. The stacks hold whether an
                                    enemy moves before or after Lionheart, on either team. Damage
                                    taken through Protection is not a direct hit on the protector,
                                    so Meatshield&apos;s &quot;directly damaged this round&quot;
                                    repair needs a hit aimed at him. A standing &quot;+20%
                                    defense&quot; passive (Grif, Hermes) lowers the damage its owner
                                    takes. Lionheart&apos;s crit grants belong to the skill they are
                                    written on: a crit by his active gives Attack Up II and one by
                                    his charged skill gives Attack Up III. More implant and gear-set
                                    effects will be added in future updates.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Themes Section */}
                    <section id="themes" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Themes & Appearance
                        </h2>
                        <div className="card space-y-4">
                            <p className="text-theme-text">
                                Customize the appearance of the calculator by choosing between
                                different themes. The theme switcher is located on your Profile page
                                and is available to authenticated users.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Available Themes
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Dark:</strong> The default dark theme with a clean,
                                        professional aesthetic
                                    </li>
                                    <li>
                                        <strong>Synthwave:</strong> A vibrant retro-futuristic theme
                                        featuring neon pink and cyan accents with visual effects
                                    </li>
                                </ul>
                            </div>

                            <p className="text-theme-text">
                                Your theme preference is saved locally in your browser, so your
                                choice will persist whenever you return to the calculator.
                            </p>
                        </div>
                    </section>

                    {/* Profile & Account Section */}
                    <section id="profile" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Profile & Account
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Overview</h3>
                            <p className="text-theme-text">
                                The Profile page is accessible to all users — no account required.
                                Anonymous users can manage their local data, back up and restore,
                                and configure data management settings without signing in. Signing
                                in unlocks cloud sync and additional account features.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Data Management</h4>
                                <p className="text-theme-text mb-2">
                                    The Data Management section controls how your data is stored and
                                    synced. It is available to signed-in users only.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Sync toggle:</strong> Enable or disable cloud sync.
                                        When enabled, all data is written to Supabase in addition to
                                        localStorage. When disabled, data is stored in localStorage
                                        only and the cloud copy is not updated. The sync flag itself
                                        is saved in localStorage on this device — disabling sync on
                                        one device does not affect other devices.
                                    </li>
                                    <li>
                                        <strong>Clear &amp; re-sync:</strong> Uploads everything
                                        from your current local data, then removes anything the
                                        cloud still holds that your local data does not. Useful if
                                        your cloud data has become out of sync with your local data.
                                        Anything this browser cannot read — a section that is
                                        missing or unreadable locally — is left untouched rather
                                        than deleted, and the same goes for anything that failed to
                                        upload. Your local copy is never at risk, and sync remains
                                        enabled after the operation.
                                    </li>
                                </ul>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">Usage Tracking</h4>
                                <p className="text-theme-text mb-2">
                                    The planner records usage to see which pages and tools are used
                                    and which errors people hit:
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        The pages you open and how long each stays visible on screen
                                    </li>
                                    <li>
                                        Clicks on main buttons such as navigation, import and
                                        autogear
                                    </li>
                                    <li>
                                        JavaScript errors, with the app version and page they
                                        happened on
                                    </li>
                                    <li>
                                        The site you arrived from and whether you are on desktop,
                                        tablet or mobile
                                    </li>
                                    <li>
                                        A random ID stored in this browser, and your account when
                                        you are signed in
                                    </li>
                                </ul>
                                <p className="text-theme-text mt-2">
                                    No cookies are used. Error reports include the error message,
                                    which can quote data the app was working with. Raw records,
                                    including the browser ID and account link, are deleted after 7
                                    days; only daily totals are kept. To opt out, tick{' '}
                                    <strong>Don&apos;t track my usage in this browser</strong> on
                                    the Profile page.
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Backup &amp; Restore
                                </h4>
                                <p className="text-theme-text mb-2">
                                    Backup and restore controls are located on the Profile page,
                                    available to all users including anonymous users. Use backup to
                                    export a local copy of your data and restore to reload it on
                                    this or another device. The file covers your ships, gear
                                    inventory, loadouts, teams, encounters and engineering stats.
                                </p>
                                <p className="text-theme-text">
                                    Restoring while signed in replaces your cloud data with the
                                    contents of the file: everything in the backup is uploaded
                                    first, and only then is anything the backup does not contain
                                    removed. If the upload fails, nothing is deleted. A section the
                                    file does not mention at all is left alone rather than emptied,
                                    so an older backup taken before gear was included will not clear
                                    your inventory.
                                </p>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    Connected Integrations
                                </h4>
                                <p className="text-theme-text mb-2">
                                    The Connected Integrations section is a placeholder for future
                                    third-party integrations.
                                </p>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>
                                        <strong>Cubedweb Hangar:</strong> The previous Cubedweb
                                        hangar sharing integration is deprecated while a new sharing
                                        system is in development.
                                    </li>
                                    <li>
                                        <strong>Starborne Frontiers API:</strong> A direct
                                        integration with the Starborne Frontiers API is coming soon,
                                        which will simplify data import.
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>

                    {/* AI Assistants Section */}
                    <section id="ai-assistants" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            AI Assistants (MCP)
                        </h2>
                        <div className="card space-y-4">
                            <h3 className="text-xl font-semibold mb-2">Overview</h3>
                            <p className="text-theme-text">
                                You can connect an AI assistant that supports the Model Context
                                Protocol (MCP), such as Claude, to your planner account. The
                                assistant can then look up ships, read your own fleet and run
                                simulated battles with it to answer questions about it. It reads the
                                data saved to your account, so sign in and let your data sync first.
                            </p>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">How to Connect</h4>
                                <ol className="text-theme-text list-decimal pl-4 space-y-1">
                                    <li>
                                        In your assistant, add a custom connector (remote MCP
                                        server) with the URL{' '}
                                        <code className="break-all">
                                            https://starborneplanner.com/mcp
                                        </code>
                                        . In Claude Code:{' '}
                                        <code className="break-all">
                                            claude mcp add --transport http starborne
                                            https://starborneplanner.com/mcp
                                        </code>
                                    </li>
                                    <li>
                                        When the assistant opens the planner&apos;s &quot;Connect an
                                        app&quot; page, sign in with Google or email.
                                    </li>
                                    <li>Check the app name and click Approve.</li>
                                </ol>
                            </div>

                            <div className="p-4 bg-dark-lighter">
                                <h4 className="font-semibold text-primary mb-2">
                                    What the Assistant Can Do
                                </h4>
                                <ul className="text-theme-text list-disc pl-4 space-y-1">
                                    <li>Ship search, ship details and skill text</li>
                                    <li>Gear set and implant reference data</li>
                                    <li>Your profiles (main and alt accounts)</li>
                                    <li>
                                        Your fleet: ships with their affinity, faction, copies,
                                        equipped gear, implants and final stats
                                    </li>
                                    <li>
                                        Search your gear and implant inventory by slot, set, rarity,
                                        stars, level and stats, and see what is equipped
                                    </li>
                                    <li>Your engineering stats</li>
                                    <li>
                                        Your saved loadouts and team loadouts with their ships and
                                        gear, and your saved Autogear team selections
                                    </li>
                                    <li>
                                        Run your ships through the combat simulator against your own
                                        ships, reference ships or a bounty boss with its adds, and
                                        sweep one stat to see where it stops mattering
                                    </li>
                                    <li>
                                        Replay one simulated fight as a full turn-by-turn log, to
                                        see what each ship did, in order
                                    </li>
                                </ul>
                            </div>

                            <div className="mt-4 p-4 bg-yellow-900/50 border border-yellow-700">
                                <h4 className="font-semibold text-yellow-200 mb-2">
                                    What It Cannot Change
                                </h4>
                                <p className="text-yellow-100">
                                    A connected assistant cannot change your ships, gear or
                                    loadouts, or your account email or password. The only thing it
                                    can update is the display name and avatar on your account. Make
                                    all other changes on the website.
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Changelog Section */}
                    <section id="changelog" className="space-y-4 [counter-increment:section]">
                        <h2 className="text-2xl font-bold before:content-[counter(section)'.'] before:mr-2">
                            Changelog
                        </h2>
                        <div className="card space-y-4">
                            <p className="text-theme-text">
                                A full history of updates and fixes. The latest version is{' '}
                                <span className="text-primary font-semibold">
                                    {CURRENT_VERSION}
                                </span>
                                .
                            </p>
                            <div className="max-h-[60vh] overflow-y-auto pr-2 space-y-4">
                                {CHANGELOG.map((entry) => (
                                    <div
                                        key={entry.version}
                                        className="p-4 bg-dark-lighter border border-dark-border"
                                    >
                                        <h3 className="font-semibold text-primary mb-2">
                                            Version {entry.version} — {entry.date}
                                        </h3>
                                        <ul className="text-theme-text list-disc pl-4 space-y-1">
                                            {entry.changes.map((change, index) => (
                                                <li key={index}>{change}</li>
                                            ))}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </section>
                </div>
            </PageLayout>
        </>
    );
};

export default DocumentationPage;
