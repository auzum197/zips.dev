import manifest from "./avatars-manifest.json";
const AVATARS = new Set<string>(manifest.avatars);
const AUTHORS: Record<string, string> = manifest.authors;
export function avatarKey(author: string): string | null {
    const trimmed = author.trim();
    return /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(trimmed) ? trimmed.toLowerCase() : null;
}
export function getAvatarPath(author: string | null | undefined): string | null {
    if (!author)
        return null;
    const key = avatarKey(author);
    return key && AVATARS.has(key) ? `/avatars/${key}.png` : null;
}
export function getAuthorGithub(owner: string): string | null {
    const name = owner.replace(/\s*<[^>]+>\s*$/, "").trim();
    return AUTHORS[name] ?? null;
}
