import * as HoverCardPrimitive from "@ui-sdk/react/hover-card";
import * as React from "react";
import {
  asChildProps,
  portalContainer,
  radixVariables,
  useOpenState,
} from "./popup";

// Replaces radix-ui/hover-card with the UI SDK hover card, see
// fihub/vite/overrides.ts. Content renders in the browser's top layer, so the
// portal only passes its children through.

const OpenContext = React.createContext(false);

interface RootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  openDelay?: number;
  closeDelay?: number;
  children?: React.ReactNode;
}

export function Root({
  open,
  defaultOpen,
  onOpenChange,
  openDelay = 700,
  closeDelay = 300,
  children,
}: RootProps) {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange);
  return (
    <OpenContext.Provider value={isOpen}>
      <HoverCardPrimitive.HoverCard
        container={portalContainer()}
        open={isOpen}
        delay={openDelay}
        closeDelay={closeDelay}
        onOpenChange={(next) => setOpen(next)}
      >
        {children}
      </HoverCardPrimitive.HoverCard>
    </OpenContext.Provider>
  );
}

export const Trigger = React.forwardRef<
  HTMLAnchorElement,
  React.ComponentPropsWithoutRef<"a"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => (
  <HoverCardPrimitive.HoverCardTrigger
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
Trigger.displayName = "HoverCardTrigger";

export function Portal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

type ContentProps = Omit<React.ComponentPropsWithoutRef<"div">, "dir"> & {
  asChild?: boolean;
  forceMount?: boolean;
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  align?: "start" | "center" | "end";
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number | Partial<Record<string, number>>;
};

export const Content = React.forwardRef<HTMLDivElement, ContentProps>(
  (
    {
      asChild,
      forceMount,
      avoidCollisions: _avoidCollisions,
      collisionPadding,
      style,
      children,
      ...props
    },
    ref
  ) => {
    const open = React.useContext(OpenContext);
    return (
      <HoverCardPrimitive.HoverCardContent
        ref={ref}
        data-state={open ? "open" : "closed"}
        keepMounted={forceMount}
        collisionPadding={
          typeof collisionPadding === "number" ? collisionPadding : undefined
        }
        style={radixVariables("hover-card", style)}
        {...props}
        {...asChildProps(asChild, children)}
      />
    );
  }
);
Content.displayName = "HoverCardContent";

export {
  Root as HoverCard,
  Trigger as HoverCardTrigger,
  Content as HoverCardContent,
};
