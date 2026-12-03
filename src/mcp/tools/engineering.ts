import { z } from 'zod';
import { fetchEngineeringStats } from '../../services/fleetReads';
import { statView } from '../gearView';
import type { McpTool } from '../types';
import { profileIdField, resolveProfileId } from './profiles';

const getMyEngineeringInput = z.object({ profile_id: profileIdField });

export const getMyEngineering: McpTool<z.output<typeof getMyEngineeringInput>> = {
    name: 'get_my_engineering',
    description:
        'Your engineering stats, grouped by ship type. Supporter (buffer) ships use the SUPPORTER tree, so there is no SUPPORTER_BUFFER entry.',
    input: getMyEngineeringInput,
    run: async ({ profile_id }, ctx) => {
        const profileId = await resolveProfileId(ctx, profile_id);
        const engineering = await fetchEngineeringStats(ctx.db, profileId);
        return {
            engineering: (engineering?.stats ?? []).map((entry) => ({
                shipType: entry.shipType,
                stats: entry.stats.map(statView),
            })),
        };
    },
};
