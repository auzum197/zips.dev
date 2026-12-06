import type { Meta, StoryObj } from "@storybook/nextjs";
import MetaPanel from "@/components/meta-panel";
import PreviewSurface from "@/components/preview-surface";
import SharePopover from "@/components/share-popover";
import ZipDocument from "@/components/zip-document";
import { Button } from "@/components/ui/button";
import { makeZip } from "@/lib/fixtures";

const zip = makeZip({ slug: "my-draft", number: null, displayNumber: "???", kind: "draft", filename: "my-draft.md", status: "Draft", revision: null, discussionsTo: null, upstreamPath: "", upstreamUrl: "" });
const html = zip.headings
    .map((h) => `<h${h.level} id="${h.id}">${h.text}</h${h.level}>\n<p>Unified Addresses bundle the receivers of several pools into one address, so that a sender does not choose a pool.</p>`)
    .join("\n");
const document = <ZipDocument zip={zip} html={html} panel={<MetaPanel zip={zip} prs={[]} crossrefs={null}/>}/>;

const meta: Meta<typeof PreviewSurface> = {
    title: "ZIPs/PreviewSurface",
    component: PreviewSurface,
    parameters: { viewport: { defaultViewport: "page-wide" } },
    args: { name: zip.filename, children: document },
};
export default meta;
type Story = StoryObj<typeof PreviewSurface>;

export const OwnDraft: Story = {
    args: {
        start: <Button variant="ghost" size="sm" className="-ml-1 text-muted-foreground">Preview</Button>,
        actions: <SharePopover shared={false} link={null} onToggle={() => { }}/>,
    },
};
export const FromLink: Story = {
    args: {
        enter: "fade",
        start: <span className="pl-2.5 font-mono text-base font-semibold tracking-tight">zip<span className="text-accent">reader</span></span>,
    },
};
