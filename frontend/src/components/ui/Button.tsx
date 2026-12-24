import { Slot } from "@radix-ui/react-slot";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import * as React from "react";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
	"inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 touch:min-h-11 short:touch:min-h-9",
	{
		variants: {
			variant: {
				// Fades to the same white as an unavailable `outline` button, so it does not look like one that works.
				default:
					"forced-colors:[border:1px_solid] bg-primary text-primary-foreground shadow hover:bg-primary/90 disabled:bg-background disabled:text-foreground disabled:shadow-[inset_0_0_0_1px_hsl(var(--border))]",
				// Marks what is selected or active now, so that solid navy always means an action.
				current: "border border-primary bg-primary/10 font-semibold text-primary hover:bg-primary/15",
				// The tab or page being shown, inside a grey track. `current` is for a chosen setting.
				tab: "forced-colors:[border:2px_solid_Highlight] bg-background font-semibold text-foreground shadow-sm hover:bg-background",
				destructive: "forced-colors:[border:1px_solid] bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
				outline: "border bg-background shadow-sm hover:bg-accent hover:text-accent-foreground",
				ghost: "hover:bg-accent hover:text-accent-foreground",
				link: "text-primary underline-offset-4 hover:underline"
			},
			size: {
				default: "h-9 px-4 py-2",
				sm: "h-8 rounded-md px-3 text-xs [@media(min-width:768px)_and_(min-height:501px)]:text-sm",
				lg: "h-10 rounded-md px-8",
				icon: "h-9 w-9 touch:min-w-11"
			}
		},
		defaultVariants: {
			variant: "default",
			size: "default"
		}
	}
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
	asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild = false, ...props }, ref) => {
	const Comp = asChild ? Slot : "button";
	return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
});
Button.displayName = "Button";

export { Button };
