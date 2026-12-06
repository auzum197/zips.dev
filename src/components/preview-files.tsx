"use client";
import LocalDraftsTable from "@/components/local-drafts-table";
import PreviewHeader from "@/components/preview-header";
import { removeDraft, setShared, stopAll, useLocalDrafts } from "@/lib/local-drafts";
export default function PreviewFiles() {
    const drafts = useLocalDrafts();
    return (<>
      <PreviewHeader active="files" count={drafts?.length ?? null}/>
      {drafts && <LocalDraftsTable drafts={drafts} onToggle={(id, on) => void setShared(id, on)} onRemove={(id) => void removeDraft(id)} onStopAll={() => void stopAll()}/>}
    </>);
}
