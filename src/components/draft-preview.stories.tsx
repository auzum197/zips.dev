import type { Meta, StoryObj } from "@storybook/nextjs";
import DraftPreview from "@/components/draft-preview";

const meta: Meta<typeof DraftPreview> = {
    title: "ZIPs/DraftPreview",
    component: DraftPreview,
    parameters: { viewport: { defaultViewport: "page-wide" } },
};
export default meta;
type Story = StoryObj<typeof DraftPreview>;

/** Drop a Markdown file on the canvas, or open one with the link: the
 *  story becomes the document page. A file of another type shows the
 *  message. */
export const Empty: Story = {
    args: { links: { routes: [["zip-0032", "/zip/32/"]], assets: [] } },
};
