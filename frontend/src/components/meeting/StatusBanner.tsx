import { AlertCircle, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface StatusBannerProps {
	tone: "info" | "error";
	title: string;
	detail: string;
	/** One short line about the consequence for phones held sideways, where the full detail takes too much room. */
	shortDetail?: string;
	/** Cuts the detail off instead of growing to a second line. The full text stays available to screen readers.
	 *  Such a notice comes and goes by itself, so its message has to go through `announce()` to be read out. */
	isSingleLine?: boolean;
	children?: ReactNode;
}

export function StatusBanner({ tone, title, detail, shortDetail, isSingleLine = false, children }: StatusBannerProps) {
	const Icon = tone === "error" ? AlertCircle : Info;
	return (
		<div
			className={cn(
				"flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border bg-background px-3 py-1.5 text-sm leading-5 rail:px-2 rail:text-[13px]",
				tone === "error" ? "border-destructive/40 bg-destructive/5" : "bg-muted/50",
				isSingleLine && "flex-nowrap py-1"
			)}
			role={tone === "error" ? "alert" : isSingleLine ? undefined : "status"}
		>
			{!isSingleLine && <Icon className={cn("h-4 w-4 shrink-0", tone === "error" ? "text-destructive" : "text-muted-foreground")} aria-hidden="true" />}
			<p className={cn("flex-1", isSingleLine ? "min-w-0 truncate" : "min-w-[min(11.5rem,60%)] rail:min-w-0 rail:basis-[75%]")} title={isSingleLine ? `${title} · ${detail}` : undefined}>
				<span className={cn("font-medium", tone === "error" && "text-destructive")}>{title}</span>
				<span className={cn("text-muted-foreground", shortDetail && "rail:hidden")}> · {detail}</span>
				{shortDetail && <span className="hidden text-muted-foreground rail:inline"> · {shortDetail}</span>}
			</p>
			{children && <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2 rail:w-full rail:justify-end rail:gap-1 rail:[&_button]:px-1.5 rail:[&_button]:text-xs">{children}</div>}
		</div>
	);
}
