import * as DialogPrimitive from "@ui-sdk/react/dialog";
import * as React from "react";
import {
  asChildProps,
  portalContainer,
  type DismissHandlers,
  focusProps,
  preventsDismiss,
  useOpenState,
} from "./popup";

// Replaces radix-ui/dialog with the UI SDK dialog, see fihub/vite/overrides.ts.
// Content renders in the browser's top layer, so the portal only passes its
// children through.

interface DialogContextValue {
  open: boolean;
  handlersRef: React.MutableRefObject<DismissHandlers | undefined>;
}

const DialogContext = React.createContext<DialogContextValue | null>(null);

const useDialogContext = () => {
  const context = React.useContext(DialogContext);
  if (!context) {
    throw new Error("Dialog parts must be inside Dialog.Root");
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
    <DialogContext.Provider value={context}>
      <DialogPrimitive.Dialog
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
      </DialogPrimitive.Dialog>
    </DialogContext.Provider>
  );
}

/**
 * Wraps a UI SDK dialog part in the Radix part interface with asChild.
 *
 * @param Part the UI SDK part.
 * @param displayName the Radix part name.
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

export const Trigger = part<HTMLButtonElement>(
  DialogPrimitive.DialogTrigger,
  "DialogTrigger"
);
export const Title = part<HTMLHeadingElement>(
  DialogPrimitive.DialogTitle,
  "DialogTitle"
);
export const Description = part<HTMLParagraphElement>(
  DialogPrimitive.DialogDescription,
  "DialogDescription"
);
export const Close = part<HTMLButtonElement>(
  DialogPrimitive.DialogClose,
  "DialogClose"
);

export function Portal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export const Overlay = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & {
    asChild?: boolean;
    forceMount?: boolean;
  }
>(({ asChild, forceMount: _forceMount, children, ...props }, ref) => {
  const { open } = useDialogContext();
  return (
    <DialogPrimitive.DialogBackdrop
      ref={ref}
      data-state={open ? "open" : "closed"}
      {...props}
      {...asChildProps(asChild, children)}
    />
  );
});
Overlay.displayName = "DialogOverlay";

type ContentProps = React.ComponentPropsWithoutRef<"div"> &
  DismissHandlers & {
    asChild?: boolean;
    forceMount?: boolean;
  };

export const Content = React.forwardRef<HTMLDivElement, ContentProps>(
  (
    {
      asChild,
      forceMount,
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
    const { open, handlersRef } = useDialogContext();
    React.useLayoutEffect(() => {
      handlersRef.current = {
        onEscapeKeyDown,
        onPointerDownOutside,
        onInteractOutside,
        onFocusOutside,
      };
    });

    return (
      <DialogPrimitive.DialogContent
        ref={ref}
        data-state={open ? "open" : "closed"}
        keepMounted={forceMount}
        {...focusProps({ onOpenAutoFocus, onCloseAutoFocus })}
        {...props}
        {...asChildProps(asChild, children)}
      />
    );
  }
);
Content.displayName = "DialogContent";

export {
  Root as Dialog,
  Trigger as DialogTrigger,
  Portal as DialogPortal,
  Overlay as DialogOverlay,
  Content as DialogContent,
  Title as DialogTitle,
  Description as DialogDescription,
  Close as DialogClose,
};
