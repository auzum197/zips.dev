import type { Meta, StoryObj } from "@storybook/nextjs";
import UpgradeZipTable from "@/components/upgrade-zip-table";

const meta: Meta<typeof UpgradeZipTable> = {
    title: "Upgrades/UpgradeZipTable",
    component: UpgradeZipTable,
};
export default meta;
type Story = StoryObj<typeof UpgradeZipTable>;

export const Default: Story = {
    args: {
        docs: [
            { key: "zip-0200", number: 200, title: "Network Upgrade Mechanism", status: "Final", category: "Network", href: "/zip/200/" },
            { key: "zip-1015", number: 1015, title: "Community Grants Lockbox Funding", status: "Final", category: "Consensus", href: "/zip/1015/" },
            // not merged: the row links to the document in the open PR
            { key: "zip-1101", number: 1101, title: "Proposed Change to Funding Amount", status: "Draft", category: "", href: "/prs/1432/zip-1101/", pr: { number: 1432, href: "/prs/1432/", source: null } },
            // in no snapshot
            { key: "draft-example-fee-change", number: null, title: "", status: "", category: "", href: null },
        ],
    },
};
