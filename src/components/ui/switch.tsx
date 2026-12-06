import { cn } from "@/lib/utils";
function Switch({ checked, onCheckedChange, className, ...props }: Omit<React.ComponentProps<"button">, "onChange"> & {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
}) {
    return (<button type="button" role="switch" aria-checked={checked} onClick={() => onCheckedChange(!checked)} className={cn("box-border inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-[1.5px] p-[2px] align-middle transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:cursor-default disabled:opacity-60", checked ? "border-success bg-success" : "border-faint bg-transparent", className)} {...props}>
      <span className={cn("h-[13px] w-[13px] rounded-full transition-[translate,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none", checked ? "translate-x-4 bg-background" : "bg-faint")}/>
    </button>);
}
export { Switch };
