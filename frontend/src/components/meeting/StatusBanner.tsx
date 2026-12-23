import { AlertCircle, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface StatusBannerProps {
	tone: "info" | "error";
	title: string;
	detail: string;
	/** One short line about the consequence for phones held sideways, where the full detail takes too much room. */
	shortDetail?: string;
	children?: ReactNode;
}

export function StatusBanner({ tone, title, detail, shortDetail, children }: StatusBannerProps) {
	const Icon = tone === "error" ? AlertCircle : Info;
	return (
		<div
			className={cn(
				"flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border bg-background px-3 py-1.5 text-sm leading-5 rail:px-2 rail:text-[13px]",
				tone === "error" ? "border-destructive/40 bg-destructive/5" : "bg-muted/50"
			)}
			role={tone === "error" ? "alert" : "status"}
		>
			<Icon className={cn("h-4 w-4 shrink-0", tone === "error" ? "text-destructive" : "text-muted-foreground")} aria-hidden="true" />
			<p className="min-w-[min(11.5rem,60%)] flex-1 rail:min-w-0 rail:basis-[75%]">
				<span className={cn("font-medium", tone === "error" && "text-destructive")}>{title}</span>
				<span className={cn("text-muted-foreground", shortDetail && "rail:hidden")}> · {detail}</span>
				{shortDetail && <span className="hidden text-muted-foreground rail:inline"> · {shortDetail}</span>}
			</p>
			{children && <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2 rail:w-full rail:justify-end rail:gap-1 rail:[&_button]:px-1.5 rail:[&_button]:text-xs">{children}</div>}
		</div>
	);
}
