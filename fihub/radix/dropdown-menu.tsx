import { createMenu } from "./menu";

// Replaces radix-ui/dropdown-menu with the UI SDK menu, see fihub/vite/overrides.ts.

export const {
  Root,
  Trigger,
  Portal,
  Content,
  Item,
  Group,
  Label,
  Separator,
  Sub,
  SubTrigger,
  SubContent,
} = createMenu("dropdown-menu");
