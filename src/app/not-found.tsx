import NotFoundRegister from "@/components/not-found-register";
import { LOCALES, type Locale } from "@/i18n/config";
import { getNumberedZips, localTitle } from "@/lib/data";
import { statusGroup } from "@/lib/types";
export default function NotFound() {
    const zips = getNumberedZips()
        .map((z) => ({
            number: z.number as number,
            group: statusGroup(z.status),
            titles: Object.fromEntries(LOCALES.map((l) => [l.id, localTitle(z, l.id)])) as Record<Locale, string>,
        }))
        .sort((a, b) => a.number - b.number);
    return <NotFoundRegister zips={zips}/>;
}
