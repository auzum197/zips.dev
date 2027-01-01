import { getAvatarPath } from "@/lib/avatars";
import { cn } from "@/lib/utils";
export default function GithubAuthor({ author, label, fallback, className, }: {
    author: string | null | undefined;
    label?: string;
    fallback: string;
    className?: string;
}) {
    if (!author)
        return <span className={className}>{label ?? fallback}</span>;
    const avatar = getAvatarPath(author);
    return (<a href={`https://github.com/${encodeURIComponent(author)}`} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-baseline gap-1.5 transition-colors hover:text-accent hover:underline underline-offset-2", className)}>
      {avatar && (<img src={avatar} alt="" width={16} height={16} loading="lazy" decoding="async" className="size-4 shrink-0 self-center rounded-full object-cover ring-1 ring-border-subtle"/>)}
      <span>{label ?? author}</span>
    </a>);
}
