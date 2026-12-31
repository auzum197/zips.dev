export function dateSlice(value: string | Date | undefined | null): string | null {
    if (value === undefined || value === null)
        return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}
export function shortDate(value: string | Date | undefined | null, locale: string, referenceYear = new Date().getUTCFullYear()): string | null {
    if (value === undefined || value === null)
        return null;
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime()))
        return null;
    const options: Intl.DateTimeFormatOptions = d.getUTCFullYear() === referenceYear
        ? { month: "short", day: "numeric", timeZone: "UTC" }
        : { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
    return new Intl.DateTimeFormat(locale, options).format(d);
}
