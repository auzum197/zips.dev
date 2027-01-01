import Link from "@/i18n/link";
import { useLocale, useTranslations } from "next-intl";
import { localTitle } from "@/lib/data";
import { useLabels } from "@/i18n/labels";
import StatusBadge from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { UpgradeDoc } from "@/lib/types";
const isDeployment = (d: UpgradeDoc): boolean => d.title.startsWith("Deployment of") && Boolean(d.href);
export default function UpgradeZipTable({ docs }: {
    docs: UpgradeDoc[];
}) {
    const t = useTranslations("Table");
    const locale = useLocale();
    const label = useLabels();
    const ordered = [...docs.filter(isDeployment), ...docs.filter((d) => !isDeployment(d))];
    return (<Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-0">{t("zip")}</TableHead>
          <TableHead>{t("title")}</TableHead>
          <TableHead className="max-sm:pr-0 max-sm:text-right">{t("status")}</TableHead>
          <TableHead className="pr-0 max-sm:hidden">{t("category")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ordered.map((d) => {
            const number = d.number !== null ? String(d.number) : "";
            const deployment = isDeployment(d);
            return (<TableRow key={d.key} className={cn("max-sm:[&>td]:py-3", deployment && "border-border bg-muted")}>
            <TableCell className="pl-0 whitespace-nowrap font-mono">
              {d.href ? (<Link href={d.href} className="hover:text-accent">{number}</Link>) : number}
            </TableCell>
            <TableCell className={cn(deployment && "font-medium")}>
              {d.href ? (<Link href={d.href} className="hover:text-accent">{d.zip ? localTitle(d.zip, locale) : d.title}</Link>) : (<span className="font-mono text-muted-foreground">{d.key}</span>)}
              {d.pr && (<Link href={d.pr.href} className="ml-2 whitespace-nowrap font-mono text-xs font-normal text-muted-foreground hover:text-accent">
                  #{d.pr.number}
                </Link>)}
              {d.category && (<div className="mt-1 text-xs font-normal text-muted-foreground sm:hidden">{label.category(d.category)}</div>)}
            </TableCell>
            <TableCell className="max-sm:pr-0 max-sm:text-right max-sm:[&>span]:justify-end">
              {d.status && <StatusBadge status={d.status}/>}
            </TableCell>
            <TableCell className="pr-0 text-muted-foreground max-sm:hidden">
              {d.category && label.category(d.category)}
            </TableCell>
          </TableRow>);
        })}
      </TableBody>
    </Table>);
}
