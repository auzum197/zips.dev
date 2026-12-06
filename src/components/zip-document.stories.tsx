import type { Meta, StoryObj } from "@storybook/nextjs";
import MetaPanel from "@/components/meta-panel";
import ZipDocument from "@/components/zip-document";
import { makeZip, mockCommit } from "@/lib/fixtures";

const meta: Meta<typeof ZipDocument> = {
    title: "ZIPs/ZipDocument",
    component: ZipDocument,
    parameters: { viewport: { defaultViewport: "page-wide" } },
};
export default meta;
type Story = StoryObj<typeof ZipDocument>;

const zip = makeZip();
const html = zip.headings
    .map((h) => `<h${h.level} id="${h.id}"><a class="hanchor" href="#${h.id}" aria-hidden="true" tabindex="-1">#</a>${h.text}</h${h.level}>\n<p>Unified Addresses bundle the receivers of several pools into one address, so that a sender does not choose a pool.</p>`)
    .join("\n");

/** A published ZIP: the panel links to the upstream file. */
export const Published: Story = {
    args: { zip, html, panel: <MetaPanel zip={zip} prs={[]} crossrefs={null} commit={mockCommit}/> },
};

/** A local file (DraftPreview): no number, and no upstream file in the panel. */
export const LocalFile: Story = {
    args: (() => {
        const draft = makeZip({ slug: "my-draft", number: null, displayNumber: "???", kind: "draft", filename: "my-draft.md", status: "Draft", revision: null, discussionsTo: null, upstreamPath: "", upstreamUrl: "" });
        return { zip: draft, html, panel: <MetaPanel zip={draft} prs={[]} crossrefs={null}/> };
    })(),
};
