import * as DrawerPrimitive from "@ui-sdk/react/drawer";
import * as React from "react";
import {
  asChildProps,
  portalContainer,
  type DismissHandlers,
  focusProps,
  preventsDismiss,
  stayOutsideLinks,
  triggerProps,
  useOpenState,
} from "./popup";

// Replaces vaul, a drawer built on the Radix dialog, with the UI SDK drawer,
// see fihub/vite/overrides.ts. Covers the parts upstream uses.

interface DrawerContextValue {
  open: boolean;
  handlersRef: React.MutableRefObject<DismissHandlers | undefined>;
}

const DrawerContext = React.createContext<DrawerContextValue | null>(null);

const useDrawerContext = () => {
  const context = React.useContext(DrawerContext);
  if (!context) {
    throw new Error("Drawer parts must be inside Drawer.Root");
  }
  return context;
};

interface RootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  modal?: boolean;
  children?: React.ReactNode;
}

function Root({
  open,
  defaultOpen,
  onOpenChange,
  onClose,
  modal = true,
  children,
}: RootProps) {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange);
  const handlersRef = React.useRef<DismissHandlers>(undefined);
  const context = React.useMemo(
    () => ({ open: isOpen, handlersRef }),
    [isOpen]
  );

  return (
    <DrawerContext.Provider value={context}>
      <DrawerPrimitive.Drawer
        container={portalContainer()}
        open={isOpen}
        modal={modal}
        side="bottom"
        onOpenChange={(next, details) => {
          if (!next && preventsDismiss(handlersRef.current, details)) {
            details.cancel();
            return;
          }
          setOpen(next);
          if (!next) {
            onClose?.();
          }
        }}
      >
        {children}
      </DrawerPrimitive.Drawer>
    </DrawerContext.Provider>
  );
}

/**
 * Wraps a UI SDK drawer part in the vaul part interface with asChild.
 *
 * @param Part the UI SDK part.
 * @param displayName the vaul part name.
 * @returns the part component.
 */
function part<E extends HTMLElement>(
  Part: React.ElementType,
  displayName: string
) {
  const Component = React.forwardRef<
    E,
    React.HTMLAttributes<E> & { asChild?: boolean }
  >(({ asChild, children, ...props }, ref) => (
    <Part ref={ref} {...props} {...asChildProps(asChild, children)} />
  ));
  Component.displayName = displayName;
  return Component;
}

const Trigger = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<"button"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => (
  <DrawerPrimitive.DrawerTrigger
    ref={ref}
    {...props}
    {...triggerProps("button", asChild, children, stayOutsideLinks)}
  />
));
Trigger.displayName = "DrawerTrigger";
const Title = part<HTMLHeadingElement>(
  DrawerPrimitive.DrawerTitle,
  "DrawerTitle"
);
const Description = part<HTMLParagraphElement>(
  DrawerPrimitive.DrawerDescription,
  "DrawerDescription"
);
const Close = part<HTMLButtonElement>(
  DrawerPrimitive.DrawerClose,
  "DrawerClose"
);
const Handle = part<HTMLDivElement>(
  DrawerPrimitive.DrawerHandle,
  "DrawerHandle"
);

function Portal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

const Overlay = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => {
  const { open } = useDrawerContext();
  return (
    <DrawerPrimitive.DrawerBackdrop
      ref={ref}
      data-state={open ? "open" : "closed"}
      {...props}
      {...asChildProps(asChild, children)}
    />
  );
});
Overlay.displayName = "DrawerOverlay";

const Content = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> &
    DismissHandlers & { asChild?: boolean }
>(
  (
    {
      asChild,
      onEscapeKeyDown,
      onPointerDownOutside,
      onInteractOutside,
      onFocusOutside,
      onOpenAutoFocus,
      onCloseAutoFocus,
      children,
      ...props
    },
    ref
  ) => {
    const { open, handlersRef } = useDrawerContext();
    React.useLayoutEffect(() => {
      handlersRef.current = {
        onEscapeKeyDown,
        onPointerDownOutside,
        onInteractOutside,
        onFocusOutside,
      };
    });

    return (
      <DrawerPrimitive.DrawerContent
        ref={ref}
        data-state={open ? "open" : "closed"}
        {...focusProps({ onOpenAutoFocus, onCloseAutoFocus })}
        {...props}
        {...asChildProps(asChild, children)}
      />
    );
  }
);
Content.displayName = "DrawerContent";

export const Drawer = {
  Root,
  Trigger,
  Portal,
  Overlay,
  Content,
  Title,
  Description,
  Close,
  Handle,
};
