import { cn } from "@/lib/utils";
/* The series of the text lines: a heading, then five lines, again and
 * again. The series is fixed, so the skeleton is the same each time. */
const LINES = ["w-full", "w-11/12", "w-full", "w-10/12", "w-3/5", "w-full", "w-full", "w-4/5", "w-11/12", "w-2/5"];
const HEADINGS = ["w-48", "w-36", "w-44", "w-52", "w-40"];
const CONTENTS = ["w-28", "w-20", "w-24", "w-32", "w-28", "w-40"];
/** More rows than a window can show: the frame cuts the rest. */
const ROWS = 36;
const isHeading = (row: number) => row % 6 === 0;
/** When the block at a position is written. Each one comes later than the
 *  one before: quick at the start, then slower, so the page still grows
 *  after some seconds. */
const at = (position: number) => ({ animationDelay: `${Math.round(150 * position ** 1.5)}ms` });
/** The shape of a document page while the document is not there: contents,
 *  title, text and panel, in the positions that ZipDocument gives them. The
 *  text is written line by line down to the bottom edge of the window; the
 *  page does not move. The contents get one entry for each heading, written
 *  when the heading is. */
export default function DocumentSkeleton() {
    const rows = Array.from({ length: ROWS }, (_, row) => row);
    return (<div aria-busy className="relative mx-auto h-[calc(100dvh-var(--header-h,3.25rem)-var(--skeleton-rest))] max-w-[88rem] overflow-hidden pt-6 [--skeleton-rest:9.125rem] min-[48rem]:[--skeleton-rest:7.3125rem]">
        <div className="absolute left-0 top-6 hidden w-64 space-y-3 min-[70rem]:block">
          <div className="skeleton-bone h-3 w-20"/>
          {rows.filter(isHeading).map((row, i) => (<div key={row} className={cn("skeleton-bone h-3.5", CONTENTS[i % CONTENTS.length])} style={at(row + 2)}/>))}
        </div>
        <div className="mx-auto max-w-[68ch]">
          <div className="skeleton-bone mt-2 h-10 w-4/5"/>
          <div className="skeleton-bone mt-6 h-6 w-16 rounded-full" style={at(1)}/>
          <div className="mt-5 border-b border-border-subtle"/>
          <div className="mt-6">
            {rows.map((row) => (<div key={row} className={cn("flex items-end", isHeading(row) ? "h-[4.25rem]" : "h-9")}>
                <div className={cn("skeleton-bone", isHeading(row) ? cn("h-6", HEADINGS[(row / 6) % HEADINGS.length]) : cn("h-3.5", LINES[row % LINES.length]))} style={at(row + 2)}/>
              </div>))}
          </div>
        </div>
        <div className="absolute right-0 top-6 hidden w-72 space-y-3 min-[73rem]:block">
          {[0, 1, 2, 3].map((section) => (<div key={section} className="space-y-2.5 pb-4">
              <div className="skeleton-bone h-3 w-16" style={at(section * 2 + 1)}/>
              <div className="skeleton-bone h-3.5 w-32" style={at(section * 2 + 2)}/>
            </div>))}
        </div>
      </div>);
}
