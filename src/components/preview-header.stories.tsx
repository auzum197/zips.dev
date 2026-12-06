import type { Meta, StoryObj } from "@storybook/nextjs";
import PreviewHeader from "@/components/preview-header";

const meta: Meta<typeof PreviewHeader> = {
    title: "ZIPs/PreviewHeader",
    component: PreviewHeader,
    args: { count: 3 },
};
export default meta;
type Story = StoryObj<typeof PreviewHeader>;

export const New: Story = { args: { active: "new" } };
export const Files: Story = { args: { active: "files" } };
