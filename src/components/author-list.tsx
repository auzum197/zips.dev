import { getAuthorGithub, getAvatarPath } from "@/lib/avatars";
import { cn } from "@/lib/utils";
function authorParts(a: string): {
    name: string;
    email: string | null;
} {
    const m = a.match(/^(.*?)\s*<([^>]+)>\s*$/);
    return m ? { name: m[1].trim(), email: m[2].trim() } : { name: a.trim(), email: null };
}
function initialFor(name: string): string {
    const clean = name.replace(/^@/, "").trim();
    return clean ? clean[0].toUpperCase() : "?";
}
export default function AuthorList({ names }: {
    names: string[];
}) {
    const rows = names.map((raw) => {
        const parts = authorParts(raw);
        const github = getAuthorGithub(parts.name);
        const avatar = getAvatarPath(github);
        return { raw, ...parts, github, avatar };
    });
    const showAvatarColumn = rows.some((r) => r.avatar !== null);
    const hasEmail = rows.some((r) => r.email !== null);
    const avatarSize = hasEmail ? "size-[30px]" : "size-5";
    const avatarPx = hasEmail ? 30 : 20;
    return (<ul className="space-y-2.5">
      {rows.map((r) => {
            const avatarNode = showAvatarColumn ? (r.avatar ? (<img src={r.avatar} alt="" width={avatarPx} height={avatarPx} loading="lazy" decoding="async" className={cn(avatarSize, "shrink-0 rounded-full object-cover ring-1 ring-border-subtle transition-[box-shadow] duration-150 group-hover:ring-border")}/>) : (<span aria-hidden className={cn(avatarSize, "inline-flex shrink-0 items-center justify-center rounded-full bg-muted text-[0.6875rem] font-medium text-muted-foreground ring-1 ring-border-subtle")}>
              {initialFor(r.name)}
            </span>)) : null;
            const textNode = (<span className="min-w-0 flex-1">
            <span className="block truncate leading-[1.2] font-medium text-foreground transition-colors duration-150 group-hover:text-accent">
              {r.name}
            </span>
            {r.email && (<span className="mt-0.5 block truncate font-mono text-[0.6875rem] leading-[1.2] text-faint">
                {r.email}
              </span>)}
          </span>);
            return (<li key={r.raw} className="min-w-0">
            {r.github ? (<a href={`https://github.com/${encodeURIComponent(r.github)}`} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-2.5 hover:no-underline">
                {avatarNode}
                {textNode}
              </a>) : (<div className="flex items-center gap-2.5">
                {avatarNode}
                {textNode}
              </div>)}
          </li>);
        })}
    </ul>);
}
