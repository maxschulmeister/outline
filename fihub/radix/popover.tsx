import * as PopoverPrimitive from "@ui-sdk/react/popover";
import * as React from "react";
import {
  asChildProps,
  portalContainer,
  type DismissHandlers,
  focusProps,
  preventsDismiss,
  radixVariables,
  triggerProps,
  useOpenState,
} from "./popup";
import { composeRefs } from "./slot";

// Replaces radix-ui/popover with the UI SDK popover, see
// fihub/vite/overrides.ts. Content renders in the browser's top layer, so the
// portal only passes its children through.

interface Measurable {
  getBoundingClientRect(): DOMRect;
}

interface PopoverContextValue {
  open: boolean;
  anchor: Measurable | undefined;
  setAnchor: (anchor: Measurable | undefined) => void;
  handlersRef: React.MutableRefObject<DismissHandlers | undefined>;
}

const PopoverContext = React.createContext<PopoverContextValue | null>(null);

const usePopoverContext = () => {
  const context = React.useContext(PopoverContext);
  if (!context) {
    throw new Error("Popover parts must be inside Popover.Root");
  }
  return context;
};

interface RootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
  children?: React.ReactNode;
}

export function Root({
  open,
  defaultOpen,
  onOpenChange,
  modal = false,
  children,
}: RootProps) {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange);
  const [anchor, setAnchor] = React.useState<Measurable>();
  const handlersRef = React.useRef<DismissHandlers>(undefined);

  const context = React.useMemo(
    () => ({ open: isOpen, anchor, setAnchor, handlersRef }),
    [isOpen, anchor]
  );

  return (
    <PopoverContext.Provider value={context}>
      <PopoverPrimitive.Popover
        container={portalContainer()}
        open={isOpen}
        modal={modal}
        onOpenChange={(next, details) => {
          if (!next && preventsDismiss(handlersRef.current, details)) {
            details.cancel();
            return;
          }
          setOpen(next);
        }}
      >
        {children}
      </PopoverPrimitive.Popover>
    </PopoverContext.Provider>
  );
}

type TriggerProps = React.ComponentPropsWithoutRef<"button"> & {
  asChild?: boolean;
};

export const Trigger = React.forwardRef<HTMLButtonElement, TriggerProps>(
  ({ asChild, children, ...props }, ref) => (
    <PopoverPrimitive.PopoverTrigger
      ref={ref}
      {...props}
      {...triggerProps("button", asChild, children)}
    />
  )
);
Trigger.displayName = "PopoverTrigger";

type AnchorProps = React.ComponentPropsWithoutRef<"div"> & {
  asChild?: boolean;
  virtualRef?: React.RefObject<Measurable | null>;
};

export const Anchor = React.forwardRef<HTMLDivElement, AnchorProps>(
  ({ asChild, virtualRef, children, ...props }, forwardedRef) => {
    const { setAnchor } = usePopoverContext();

    React.useEffect(() => {
      if (!virtualRef) {
        return undefined;
      }
      setAnchor({
        getBoundingClientRect: () =>
          virtualRef.current?.getBoundingClientRect() ?? new DOMRect(),
      });
      return () => setAnchor(undefined);
    }, [virtualRef, setAnchor]);

    if (virtualRef) {
      return null;
    }

    const ref = composeRefs<HTMLDivElement>(forwardedRef, (node) =>
      setAnchor(node ?? undefined)
    );

    if (
      asChild &&
      React.isValidElement<{ ref?: React.Ref<unknown> }>(children)
    ) {
      return React.cloneElement(children, { ...props, ref });
    }
    return (
      <div ref={ref} {...props}>
        {children}
      </div>
    );
  }
);
Anchor.displayName = "PopoverAnchor";

export function Portal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

type ContentProps = Omit<React.ComponentPropsWithoutRef<"div">, "dir"> &
  DismissHandlers & {
    asChild?: boolean;
    forceMount?: boolean;
    side?: "top" | "right" | "bottom" | "left";
    sideOffset?: number;
    align?: "start" | "center" | "end";
    alignOffset?: number;
    avoidCollisions?: boolean;
    collisionBoundary?: unknown;
    collisionPadding?: number | Partial<Record<string, number>>;
    arrowPadding?: number;
    sticky?: string;
    hideWhenDetached?: boolean;
  };

export const Content = React.forwardRef<HTMLDivElement, ContentProps>(
  (
    {
      asChild,
      forceMount,
      side = "bottom",
      sideOffset = 0,
      align = "center",
      alignOffset = 0,
      avoidCollisions: _avoidCollisions,
      collisionBoundary: _collisionBoundary,
      collisionPadding,
      arrowPadding,
      sticky: _sticky,
      hideWhenDetached: _hideWhenDetached,
      onEscapeKeyDown,
      onPointerDownOutside,
      onInteractOutside,
      onFocusOutside,
      onOpenAutoFocus,
      onCloseAutoFocus,
      style,
      children,
      ...props
    },
    ref
  ) => {
    const { open, anchor, handlersRef } = usePopoverContext();
    React.useLayoutEffect(() => {
      handlersRef.current = {
        onEscapeKeyDown,
        onPointerDownOutside,
        onInteractOutside,
        onFocusOutside,
      };
    });

    return (
      <PopoverPrimitive.PopoverContent
        ref={ref}
        data-state={open ? "open" : "closed"}
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        collisionPadding={
          typeof collisionPadding === "number" ? collisionPadding : undefined
        }
        arrowPadding={arrowPadding}
        anchor={anchor}
        keepMounted={forceMount}
        style={radixVariables("popover", style)}
        {...focusProps({ onOpenAutoFocus, onCloseAutoFocus })}
        {...props}
        {...asChildProps(asChild, children)}
      />
    );
  }
);
Content.displayName = "PopoverContent";

type CloseProps = React.ComponentPropsWithoutRef<"button"> & {
  asChild?: boolean;
};

export const Close = React.forwardRef<HTMLButtonElement, CloseProps>(
  ({ asChild, children, ...props }, ref) => (
    <PopoverPrimitive.PopoverClose
      ref={ref}
      {...props}
      {...asChildProps(asChild, children)}
    />
  )
);
Close.displayName = "PopoverClose";

export const Arrow = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div">
>((props, ref) => <PopoverPrimitive.PopoverArrow ref={ref} {...props} />);
Arrow.displayName = "PopoverArrow";

export {
  Root as Popover,
  Trigger as PopoverTrigger,
  Anchor as PopoverAnchor,
  Portal as PopoverPortal,
  Content as PopoverContent,
  Close as PopoverClose,
  Arrow as PopoverArrow,
};
