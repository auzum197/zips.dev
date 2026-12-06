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

export const Dots: Story = { args: { variant: "dots" } };
export const Chain: Story = { args: { variant: "chain" } };
export const Line: Story = { args: { variant: "line" } };
export const Waves: Story = { args: { variant: "waves" } };
