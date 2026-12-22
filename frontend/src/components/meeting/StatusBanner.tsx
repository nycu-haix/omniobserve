import { AlertCircle, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

interface StatusBannerProps {
	tone: "info" | "error";
	title: string;
	detail: string;
	children?: ReactNode;
}

export function StatusBanner({ tone, title, detail, children }: StatusBannerProps) {
	const Icon = tone === "error" ? AlertCircle : Info;
	return (
		<div
			className={cn("flex min-w-0 items-center gap-2.5 rounded-md border bg-background px-3 py-1.5 text-sm leading-5", tone === "error" ? "border-destructive/40 bg-destructive/5" : "bg-muted/50")}
			role={tone === "error" ? "alert" : "status"}
		>
			<Icon className={cn("h-4 w-4 shrink-0", tone === "error" ? "text-destructive" : "text-muted-foreground")} aria-hidden="true" />
			<p className="min-w-0 flex-1">
				<span className={cn("font-medium", tone === "error" && "text-destructive")}>{title}</span>
				<span className="text-muted-foreground"> · {detail}</span>
			</p>
			{children}
		</div>
	);
}
