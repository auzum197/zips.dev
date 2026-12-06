import type { Meta, StoryObj } from "@storybook/nextjs";
import CopyButton from "@/components/copy-button";

const meta: Meta<typeof CopyButton> = {
    title: "ZIPs/CopyButton",
    component: CopyButton,
    parameters: { layout: "centered" },
    args: { text: "https://zipreader.org/shared/#blobabx3k2kqgmdtgx5aqz3gbk6b3o3l4m7xjxq2vqh6k5m4n3o2p1q", label: "Copy link", copiedLabel: "Copied" },
};
export default meta;
type Story = StoryObj<typeof CopyButton>;

export const Default: Story = {};
