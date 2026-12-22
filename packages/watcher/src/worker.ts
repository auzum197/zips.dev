import { config } from "./config.ts";
import { format, run } from "./core.ts";

interface Env {
    STATE: KVNamespace;
    GITHUB_TOKEN?: string;
    DISPATCH_TOKEN?: string;
    DRY_RUN?: string;
}

export default {
    async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext) {
        const report = await run(config, env.STATE, {
            token: env.GITHUB_TOKEN,
            dispatchToken: env.DISPATCH_TOKEN,
            dryRun: env.DRY_RUN !== "0",
        });
        for (const line of report.status === "idle" ? format(report).slice(0, 1) : format(report)) console.log(line);
    },
} satisfies ExportedHandler<Env>;
