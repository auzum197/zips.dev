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
          <TableHead>{t("zip")}</TableHead>
          <TableHead>{t("title")}</TableHead>
          <TableHead>{t("status")}</TableHead>
          <TableHead>{t("category")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ordered.map((d) => {
            const number = d.number !== null ? String(d.number) : "";
            const deployment = isDeployment(d);
            return (<TableRow key={d.key} className={cn(deployment && "border-border bg-muted")}>
            <TableCell className="whitespace-nowrap font-mono">
              {d.href ? (<Link href={d.href} className="hover:text-accent">{number}</Link>) : number}
            </TableCell>
            <TableCell className={cn(deployment && "font-medium")}>
              {d.href ? (<Link href={d.href} className="hover:text-accent">{d.zip ? localTitle(d.zip, locale) : d.title}</Link>) : (<span className="font-mono text-muted-foreground">{d.key}</span>)}
              {d.pr && (<Link href={d.pr.href} className="ml-2 whitespace-nowrap font-mono text-xs font-normal text-muted-foreground hover:text-accent">
                  #{d.pr.number}
                </Link>)}
            </TableCell>
            <TableCell>
              {d.status && <StatusBadge status={d.status}/>}
            </TableCell>
            <TableCell className="text-muted-foreground">
              {d.category && label.category(d.category)}
            </TableCell>
          </TableRow>);
        })}
      </TableBody>
    </Table>);
}
