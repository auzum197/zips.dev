"use client";
import { useLocale, useTranslations } from "next-intl";
import CopyButton from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import Link from "@/i18n/link";
import type { LocalDraft } from "@/lib/local-drafts";
export default function LocalDraftsTable({ drafts, onToggle, onRemove, onStopAll }: {
    drafts: LocalDraft[];
    onToggle: (id: string, shared: boolean) => void;
    onRemove: (id: string) => void;
    onStopAll: () => void;
}) {
    const t = useTranslations("Preview");
    const date = new Intl.DateTimeFormat(useLocale(), { dateStyle: "medium" });
    if (drafts.length === 0)
        return <p className="mt-6 text-[0.9375rem] text-muted-foreground">{t("empty")}</p>;
    return (<div className="mt-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="pl-0">{t("colDraft")}</TableHead>
            <TableHead scope="col" className="max-sm:hidden">{t("colSaved")}</TableHead>
            <TableHead scope="col" className="max-sm:hidden">{t("colReaders")}</TableHead>
            <TableHead scope="col" className="max-sm:hidden">{t("colLink")}</TableHead>
            <TableHead scope="col" className="w-0">{t("shared")}</TableHead>
            <TableHead className="w-0"/>
          </TableRow>
        </TableHeader>
        <TableBody>
          {drafts.map((d) => (<TableRow key={d.id}>
              <TableCell className="pl-0 align-middle max-sm:py-3">
                <Link href={`/preview/draft/?d=${d.id}`} className="font-medium text-foreground hover:text-accent">{d.title}</Link>
                <div className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{d.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground sm:hidden">
                  <span className="whitespace-nowrap">{date.format(d.saved)}</span>
                  {d.link !== null && (<>
                      <span className="whitespace-nowrap tabular-nums">{t("colReaders")} {d.readers}</span>
                      <CopyButton text={d.link} label={t("copy")} copiedLabel={t("copied")}/>
                    </>)}
                </div>
              </TableCell>
              <TableCell className="align-middle whitespace-nowrap text-muted-foreground max-sm:hidden">{date.format(d.saved)}</TableCell>
              <TableCell className="align-middle text-muted-foreground tabular-nums max-sm:hidden">{d.link !== null ? d.readers : "—"}</TableCell>
              <TableCell className="align-middle max-sm:hidden">
                {d.link !== null ? (<span className="-ml-2 inline-flex"><CopyButton text={d.link} label={t("copy")} copiedLabel={t("copied")}/></span>) : (<span className="text-faint">—</span>)}
              </TableCell>
              <TableCell className="align-middle">
                <Switch checked={d.shared} disabled={d.busy} onCheckedChange={(on) => onToggle(d.id, on)} aria-label={`${t("shared")}: ${d.title}`}/>
              </TableCell>
              <TableCell className="pr-0 align-middle">
                <Button variant="ghost" size="icon" aria-label={t("remove", { title: d.title })} title={t("remove", { title: d.title })} onClick={() => onRemove(d.id)} className="-mr-2 h-8 w-8 text-muted-foreground hover:text-destructive">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M18 6 6 18"/>
                    <path d="m6 6 12 12"/>
                  </svg>
                </Button>
              </TableCell>
            </TableRow>))}
        </TableBody>
      </Table>
      <div className="mt-4 flex justify-end">
        <Button variant="outline" size="sm" disabled={!drafts.some((d) => d.shared)} onClick={onStopAll}>{t("stopAll")}</Button>
      </div>
    </div>);
}
