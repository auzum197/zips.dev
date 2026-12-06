import { cn } from "@/lib/utils";
export type ConnectingVariant = "dots" | "chain" | "line" | "waves";
const loop = "motion-reduce:animate-none";
const Ends = ({ arrive }: { arrive?: boolean }) => (<>
    <g transform="translate(8 12)">
      <path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>
    </g>
    <g transform="translate(136 12)" className={cn(arrive && "animate-[connect-arrive_1.8s_ease_infinite]", arrive && loop)}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <path d="M14 2v6h6"/>
      <path d="M8 13h8"/>
      <path d="M8 17h5"/>
    </g>
  </>);
function Middle({ variant }: { variant: ConnectingVariant }) {
    if (variant === "dots")
        return (<>
          <path d="M46 24h76" strokeDasharray="0.1 7.5" opacity="0.4"/>
          {[0, 400, 800].map((delay) => (<circle key={delay} cx="46" cy="24" r="2.5" fill="currentColor" stroke="none" style={{ animationDelay: `${delay}ms` }} className={cn("animate-[connect-dot_1.2s_linear_infinite] [animation-fill-mode:backwards]", loop)}/>))}
        </>);
    if (variant === "chain")
        return (<>
          <path d="M46 24h20" opacity="0.4"/>
          <path d="M102 24h20" opacity="0.4"/>
          <g transform="translate(72 12)">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" className={cn("animate-[connect-chain-a_1.6s_cubic-bezier(0.77,0,0.175,1)_infinite]", loop)}/>
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" className={cn("animate-[connect-chain-b_1.6s_cubic-bezier(0.77,0,0.175,1)_infinite]", loop)}/>
          </g>
        </>);
    if (variant === "line")
        return (<>
          <path d="M46 24h76" opacity="0.2"/>
          <path d="M46 24h76" pathLength={1} strokeDasharray="1" className={cn("animate-[connect-line_1.8s_cubic-bezier(0.23,1,0.32,1)_infinite]", loop)}/>
        </>);
    return (<>
      {[0, 1, 2, 3, 4].map((i) => (<path key={i} d={`M${54 + i * 15} 16q6 8 0 16`} style={{ animationDelay: `${i * 160}ms` }} className={cn("animate-[connect-wave_1.4s_ease_infinite] [animation-fill-mode:backwards]", loop)}/>))}
    </>);
}
export default function ConnectingLink({ variant = "dots", label, className }: {
    variant?: ConnectingVariant;
    label: string;
    className?: string;
}) {
    return (<div role="status" className={cn("grid place-items-center text-muted-foreground", className)}>
      <svg viewBox="0 0 168 48" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="h-12 w-[10.5rem]">
        <Ends arrive={variant === "line"}/>
        <Middle variant={variant}/>
      </svg>
      <span className="sr-only">{label}</span>
    </div>);
}
