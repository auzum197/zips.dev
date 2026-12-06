import type { Meta, StoryObj } from "@storybook/nextjs";
import DocumentSkeleton from "@/components/document-skeleton";

const meta: Meta<typeof DocumentSkeleton> = {
    title: "ZIPs/DocumentSkeleton",
    component: DocumentSkeleton,
    parameters: { viewport: { defaultViewport: "page-wide" } },
};
export default meta;
type Story = StoryObj<typeof DocumentSkeleton>;

/** The preview page shows this while a file renders. The lines are written
 *  one after the other; load the story again to see the motion from the
 *  start. */
export const Default: Story = {};
