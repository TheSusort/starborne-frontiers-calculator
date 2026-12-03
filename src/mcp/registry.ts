import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { toolErrorMessage } from './errors';
import { getMyEngineering } from './tools/engineering';
import { getMyFleet } from './tools/fleet';
import { listGearSets, listImplants } from './tools/gear';
import { getMyLoadouts } from './tools/loadouts';
import { getMyGear } from './tools/myGear';
import { listProfiles } from './tools/profiles';
import { getShip, searchShips } from './tools/ships';
import { getShipSkills } from './tools/skills';
import { battleLog, simulateBattle, sweepStat } from './tools/simulate';
import { McpToolError, defineTool, type McpToolContext, type RegisteredMcpTool } from './types';

/** Every tool the MCP server offers. None of them writes. */
export const TOOLS: readonly RegisteredMcpTool[] = [
    defineTool(searchShips),
    defineTool(getShip),
    defineTool(getShipSkills),
    defineTool(listGearSets),
    defineTool(listImplants),
    defineTool(listProfiles),
    defineTool(getMyFleet),
    defineTool(getMyGear),
    defineTool(getMyEngineering),
    defineTool(getMyLoadouts),
    defineTool(simulateBattle),
    defineTool(sweepStat),
    defineTool(battleLog),
];

/**
 * Registers `tools` on `server`, each bound to `ctx`. The SDK validates a call's arguments against
 * the tool's `input` and answers a failure itself (`isError: true`). A tool that throws is
 * answered with `toolErrorMessage`; anything but an `McpToolError` is also logged in full, to the
 * function log only.
 */
export function registerTools(
    server: McpServer,
    ctx: McpToolContext,
    tools: readonly RegisteredMcpTool[] = TOOLS
): void {
    for (const tool of tools) {
        server.registerTool(
            tool.name,
            {
                description: tool.description,
                inputSchema: tool.input,
                annotations: { readOnlyHint: true },
            },
            async (input) => {
                try {
                    const result = await tool.run(input, ctx);
                    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
                } catch (error) {
                    if (!(error instanceof McpToolError)) {
                        console.error(`MCP tool ${tool.name} failed:`, error);
                    }
                    return {
                        content: [{ type: 'text', text: toolErrorMessage(error) }],
                        isError: true,
                    };
                }
            }
        );
    }
}
