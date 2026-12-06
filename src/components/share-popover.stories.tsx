import type { Meta, StoryObj } from "@storybook/nextjs";
import SharePopover from "@/components/share-popover";

const meta: Meta<typeof SharePopover> = {
    title: "ZIPs/SharePopover",
    component: SharePopover,
    args: { shared: false, link: null, onToggle: () => { } },
    decorators: [(Story) => <div className="flex h-64 justify-end"><Story /></div>],
};
export default meta;
type Story = StoryObj<typeof SharePopover>;

export const Off: Story = {};
export const Connecting: Story = { args: { shared: true, busy: true } };
export const Failed: Story = { args: { failed: true } };
export const Shared: Story = {
    args: { shared: true, link: "https://zipreader.org/shared/#blobabx3k2kqgmdtgx5aqz3gbk6b3o3l4m7xjxq2vqh6k5m4n3o2p1q" },
};
