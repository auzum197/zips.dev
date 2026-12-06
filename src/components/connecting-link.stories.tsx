import type { Meta, StoryObj } from "@storybook/nextjs";
import ConnectingLink from "@/components/connecting-link";

const meta: Meta<typeof ConnectingLink> = {
    title: "ZIPs/ConnectingLink",
    component: ConnectingLink,
    parameters: { layout: "centered" },
    args: { label: "Connecting…" },
};
export default meta;
type Story = StoryObj<typeof ConnectingLink>;

export const Default: Story = {};
