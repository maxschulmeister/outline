"use client";

import { type ComponentPropsWithRef, forwardRef, type ReactNode } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@fihub/ui/components/tooltip";
import { Button } from "@fihub/ui/components/button";
import { cn } from "cn";

export type TooltipIconButtonProps = Omit<
  ComponentPropsWithRef<typeof Button>,
  "children"
> & {
  children?: ReactNode;
  tooltip: string;
  side?: "top" | "bottom" | "left" | "right";
};

export const TooltipIconButton = forwardRef<
  HTMLButtonElement,
  TooltipIconButtonProps
>(({ children, tooltip, side = "bottom", className, ...rest }, ref) => (
  <Tooltip>
    <TooltipTrigger
      render={
        <Button
          variant="ghost"
          size="icon"
          {...rest}
          className={cn(
            "aui-button-icon size-6 p-1 active:scale-90",
            className
          )}
          ref={ref}
        />
      }
    >
      {children}
      <span className="aui-sr-only sr-only">{tooltip}</span>
    </TooltipTrigger>
    <TooltipContent side={side}>{tooltip}</TooltipContent>
  </Tooltip>
));

TooltipIconButton.displayName = "TooltipIconButton";
