import type { Meta, StoryObj } from "@storybook/nextjs";
import UpgradeTimeline from "@/components/upgrade-timeline";
import { makeUpgrade } from "@/lib/fixtures";

const meta: Meta<typeof UpgradeTimeline> = {
    title: "Upgrades/UpgradeTimeline",
    component: UpgradeTimeline,
};
export default meta;
type Story = StoryObj<typeof UpgradeTimeline>;

const link = (n: number) => ({ label: String(n), href: `/zip/${n}/`, title: "" });

export const Default: Story = {
    args: {
        networks: [
            { id: "mainnet", name: "Mainnet" },
            { id: "testnet", name: "Testnet" },
        ],
        upgrades: [
            makeUpgrade({
                id: "sapling",
                name: "Sapling",
                activations: {
                    mainnet: { height: 419200, date: "2018-10-29" },
                    testnet: { height: 280000, date: "2018-08-01" },
                },
            }),
            makeUpgrade({
                id: "nu6",
                name: "NU6",
                activations: {
                    mainnet: { height: 2726400, date: "2024-11-25" },
                    testnet: { height: 2976000, date: "2024-08-28" },
                },
            }),
            makeUpgrade({
                id: "nu7",
                name: "NU7",
                activations: {
                    mainnet: { height: 3543405 },
                    testnet: { height: 4465026, date: "2026-10-05" },
                },
            }),
            makeUpgrade({ id: "nu8", name: "NU8", activations: {} }),
        ],
        zips: {
            sapling: [32, 143, 205].map(link),
            nu6: [236, 253].map(link),
            nu7: [218, 235, 259].map(link),
            nu8: [{ label: "280", href: null, title: "" }],
        },
    },
};
