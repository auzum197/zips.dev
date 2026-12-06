import { cn } from "@/lib/utils";
const half = "animate-[connect-chain-a_1.6s_cubic-bezier(0.77,0,0.175,1)_infinite] motion-reduce:animate-none";
export default function ConnectingLink({ label, className }: {
    label: string;
    className?: string;
}) {
    return (<div role="status" className={cn("grid place-items-center text-muted-foreground", className)}>
      <svg viewBox="0 0 168 48" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-12 w-[10.5rem]">
        <g transform="translate(8 12)">
          <path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>
        </g>
        <path d="M46 24h20" opacity="0.4"/>
        <g transform="translate(72 12)">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" className={half}/>
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" className={cn(half, "[animation-name:connect-chain-b]")}/>
        </g>
        <path d="M102 24h20" opacity="0.4"/>
        <g transform="translate(136 12)">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <path d="M14 2v6h6"/>
          <path d="M8 13h8"/>
          <path d="M8 17h5"/>
        </g>
      </svg>
      <span className="sr-only">{label}</span>
    </div>);
}
