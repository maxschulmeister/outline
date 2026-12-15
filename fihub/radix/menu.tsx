import * as MenuPrimitive from "@ui-sdk/react/menu";
import { renderElement } from "@ui-sdk/react/primitive";
import * as React from "react";
import {
  asChildProps,
  portalContainer,
  type DismissHandlers,
  focusProps,
  preventsDismiss,
  radixVariables,
  useOpenState,
} from "./popup";
import { composeRefs, mergeProps } from "./slot";

// The Radix dropdown and context menu APIs on the UI SDK menu, used by
// dropdown-menu.tsx and context-menu.tsx. Content renders in the browser's top
// layer, so the portal only passes its children through.

type Variant = "dropdown-menu" | "context-menu";

interface MenuContextValue {
  open: boolean;
  handlersRef: React.MutableRefObject<DismissHandlers | undefined>;
}

const RootContext = React.createContext<MenuContextValue | null>(null);

const useRootContext = () => {
  const context = React.useContext(RootContext);
  if (!context) {
    throw new Error("Menu parts must be inside the menu root");
  }
  return context;
};

type Element = React.ReactElement<
  Record<string, unknown> & { ref?: React.Ref<unknown> }
>;

/**
 * Renders a child with the part's props and a Radix `data-state` attribute,
 * for parts whose upstream styles select on it.
 *
 * @param child the element passed with `asChild`.
 * @returns a UI SDK render function.
 */
const renderWithState =
  (child: Element) =>
  (props: Record<string, unknown>, state: { open?: boolean }) =>
    React.cloneElement(child, {
      ...mergeProps(props, child.props),
      ref: composeRefs(props.ref as React.Ref<unknown>, child.props.ref),
      "data-state": state.open ? "open" : "closed",
    });

interface RootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  modal?: boolean;
  dir?: "ltr" | "rtl";
  children?: React.ReactNode;
}

function Root({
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
    <RootContext.Provider value={context}>
      <MenuPrimitive.Menu
        container={portalContainer()}
        open={isOpen}
        modal={modal ? "pointer" : false}
        onOpenChange={(next, details) => {
          if (!next && preventsDismiss(handlersRef.current, details)) {
            details.cancel();
            return;
          }
          setOpen(next);
        }}
      >
        {children}
      </MenuPrimitive.Menu>
    </RootContext.Provider>
  );
}

type TriggerProps = React.ComponentPropsWithoutRef<"button"> & {
  asChild?: boolean;
};

const Trigger = React.forwardRef<HTMLButtonElement, TriggerProps>(
  ({ asChild, children, ...props }, ref) => {
    const { render, children: content } = asChildProps(asChild, children);

    return (
      <MenuPrimitive.MenuTrigger
        ref={ref}
        {...props}
        render={(triggerProps, state) =>
          renderElement(
            "button",
            {
              ...triggerProps,
              onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
                triggerProps.onClick?.(event);

                // A modal Radix menu blocks pointer events once it opens, so
                // the click never reaches a surrounding link, such as a sidebar
                // row. The UI SDK menu does not, and the browser would follow
                // the link. The menu skips a click that is already prevented,
                // so prevent it after the menu's own handler.
                event.preventDefault();
              },
            },
            render,
            state
          )
        }
      >
        {content}
      </MenuPrimitive.MenuTrigger>
    );
  }
);
Trigger.displayName = "MenuTrigger";

type ContextTriggerProps = React.ComponentPropsWithoutRef<"span"> & {
  asChild?: boolean;
  disabled?: boolean;
};

const ContextTrigger = React.forwardRef<HTMLDivElement, ContextTriggerProps>(
  ({ asChild, children, ...props }, ref) => (
    <MenuPrimitive.MenuContextTrigger
      ref={ref}
      {...props}
      {...asChildProps(asChild, children)}
    />
  )
);
ContextTrigger.displayName = "ContextMenuTrigger";

function Portal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

type ContentProps = Omit<React.ComponentPropsWithoutRef<"div">, "dir"> &
  DismissHandlers & {
    asChild?: boolean;
    forceMount?: boolean;
    loop?: boolean;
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

/**
 * Builds the content part for a menu variant.
 *
 * @param variant the Radix component the content stands in for.
 * @param Part the UI SDK content or submenu content.
 * @returns the content component.
 */
function createContent(
  variant: Variant,
  Part: typeof MenuPrimitive.MenuContent
) {
  const Content = React.forwardRef<HTMLDivElement, ContentProps>(
    (
      {
        asChild,
        forceMount,
        loop: _loop,
        avoidCollisions: _avoidCollisions,
        collisionBoundary: _collisionBoundary,
        sticky: _sticky,
        hideWhenDetached: _hideWhenDetached,
        collisionPadding,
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
      const { open, handlersRef } = useRootContext();
      React.useLayoutEffect(() => {
        if (Part === MenuPrimitive.MenuContent) {
          handlersRef.current = {
            onEscapeKeyDown,
            onPointerDownOutside,
            onInteractOutside,
            onFocusOutside,
          };
        }
      });

      return (
        <Part
          ref={ref}
          data-state={open ? "open" : "closed"}
          data-radix-menu-content=""
          collisionPadding={
            typeof collisionPadding === "number" ? collisionPadding : undefined
          }
          keepMounted={forceMount}
          style={radixVariables(variant, style)}
          {...focusProps({ onOpenAutoFocus, onCloseAutoFocus })}
          {...props}
          {...asChildProps(asChild, children)}
        />
      );
    }
  );
  Content.displayName = "MenuContent";
  return Content;
}

type ItemProps = Omit<React.ComponentPropsWithoutRef<"div">, "onSelect"> & {
  asChild?: boolean;
  disabled?: boolean;
  textValue?: string;
  onSelect?: (event: Event) => void;
};

const Item = React.forwardRef<HTMLDivElement, ItemProps>(
  ({ asChild, textValue, onSelect, children, ...props }, ref) => (
    <MenuPrimitive.MenuItem
      ref={ref}
      label={textValue}
      onSelect={onSelect ? (event) => onSelect(event) : undefined}
      {...props}
      {...asChildProps(asChild, children)}
    />
  )
);
Item.displayName = "MenuItem";

const Group = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => (
  <MenuPrimitive.MenuGroup
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
Group.displayName = "MenuGroup";

const Label = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) =>
  asChild && React.isValidElement(children) ? (
    React.cloneElement(children, props)
  ) : (
    <div ref={ref} role="presentation" {...props}>
      {children}
    </div>
  )
);
Label.displayName = "MenuLabel";

const Separator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & { asChild?: boolean }
>(({ asChild, children, ...props }, ref) => (
  <MenuPrimitive.MenuSeparator
    ref={ref}
    {...props}
    {...asChildProps(asChild, children)}
  />
));
Separator.displayName = "MenuSeparator";

interface SubProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
}

function Sub({ open, defaultOpen, onOpenChange, children }: SubProps) {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange);
  return (
    <MenuPrimitive.MenuSub open={isOpen} onOpenChange={(next) => setOpen(next)}>
      {children}
    </MenuPrimitive.MenuSub>
  );
}

const SubTrigger = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div"> & {
    asChild?: boolean;
    disabled?: boolean;
    textValue?: string;
  }
>(({ asChild, textValue: _textValue, children, ...props }, ref) => (
  <MenuPrimitive.MenuSubTrigger
    ref={ref}
    {...props}
    {...(asChild && React.isValidElement(children)
      ? { render: renderWithState(children as Element) }
      : { children })}
  />
));
SubTrigger.displayName = "MenuSubTrigger";

/**
 * Builds the parts of a Radix menu for a variant.
 *
 * @param variant the Radix component the parts stand in for.
 * @returns the parts, named as Radix exports them.
 */
export function createMenu(variant: Variant) {
  return {
    Root,
    Trigger: variant === "context-menu" ? ContextTrigger : Trigger,
    Portal,
    Content: createContent(variant, MenuPrimitive.MenuContent),
    Item,
    Group,
    Label,
    Separator,
    Sub,
    SubTrigger,
    SubContent: createContent(variant, MenuPrimitive.MenuSubContent),
  };
}
