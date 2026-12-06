import type { Meta, StoryObj } from "@storybook/nextjs";
import LocalDraftsTable from "@/components/local-drafts-table";
import type { LocalDraft } from "@/lib/local-drafts";

const draft = (id: string, title: string, shared: boolean, readers = 0): LocalDraft => ({
    id,
    title,
    name: `draft-${id}.md`,
    saved: Date.UTC(2026, 11, 5),
    shared,
    link: shared ? `https://zipreader.org/shared/#blobab${id.repeat(8)}x3k2kqgmdtgx5aqz3gbk6b3o3l4m7xjxq2vqh6k5m4n3` : null,
    busy: false,
    failed: false,
    readers,
});

const meta: Meta<typeof LocalDraftsTable> = {
    title: "ZIPs/LocalDraftsTable",
    component: LocalDraftsTable,
    args: { onToggle: () => { }, onRemove: () => { }, onStopAll: () => { } },
};
export default meta;
type Story = StoryObj<typeof LocalDraftsTable>;

export const Drafts: Story = {
    args: { drafts: [draft("a", "Shielded memo keys", false), draft("b", "Fee market for shielded pools", true, 2), draft("c", "Viewing key rotation", true)] },
};
export const Empty: Story = { args: { drafts: [] } };
